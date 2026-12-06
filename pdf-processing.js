const PDF_CHUNK_SIZE = 3000;
const MAX_PDF_AI_CHUNKS = 5;

function normalizePdfSearchText(value) {
    return String(value || "")
        .toLocaleLowerCase("az")
        .replace(/ə/g, "e")
        .replace(/ı/g, "i")
        .normalize("NFD")
        .replace(/\p{M}/gu, "");
}

const PDF_FOCUS_STOP_WORDS = new Set([
    "bu",
    "bir",
    "və",
    "ve",
    "ilə",
    "üçün",
    "qədər",
    "qeder",
    "mövzu",
    "mövzudan",
    "mövzuya",
    "mövzuları",
    "mövzular",
    "movzu",
    "movzudan",
    "movzuya",
    "movzulari",
    "movzular",
    "test",
    "sual",
    "suallar",
    "suallı",
    "sualli",
    "hazırla",
    "hazirla",
    "analiz",
    "əhatə",
    "ehate",
    "bunlardan",
    "olsun",
    "mənə",
    "mene",
    "açıq",
    "aciq",
    "qapalı",
    "qapali",
    "et",
    "ed",
    "kitab",
    "kitabdan",
    "pdf"
].map(normalizePdfSearchText));

function parsePdfPageRange(value, pageCount) {
    if (!Number.isInteger(pageCount) || pageCount < 1) {
        throw new Error("PDF-də səhifə tapılmadı.");
    }

    const range = parsePdfPageRangeBounds(value);

    if (!range) {
        return { start: 1, end: pageCount };
    }

    if (range.end > pageCount) {
        throw new Error(`Səhifə aralığı 1-${pageCount} arasında olmalıdır.`);
    }

    return range;
}

function parsePdfPageRangeBounds(value) {
    const input = String(value || "").trim();

    if (!input) {
        return null;
    }

    const match = input.match(/^(\d+)\s*(?:-\s*(\d+))?$/);

    if (!match) {
        throw new Error("Səhifə aralığını 1-100 formatında yaz.");
    }

    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);

    if (start < 1 || end < start) {
        throw new Error("Səhifə aralığı düzgün deyil.");
    }

    return { start, end };
}

function selectPdfPages(pages, range) {
    return pages
        .slice(range.start - 1, range.end)
        .map((text, index) => ({
            pageNumber: range.start + index,
            text: String(text || "").trim()
        }));
}

function createPdfChunks(
    pages,
    maxChunkSize = PDF_CHUNK_SIZE,
    overlap = 0
) {
    if (
        !Number.isInteger(maxChunkSize) ||
        maxChunkSize < 100 ||
        !Number.isInteger(overlap) ||
        overlap < 0 ||
        overlap >= maxChunkSize
    ) {
        throw new Error("PDF hissəsinin ölçüsü düzgün deyil.");
    }

    const text = pages
        .filter(page => page.text)
        .map(page => `\n\n[Səhifə ${page.pageNumber}]\n${page.text}`)
        .join("");
    const chunks = [];

    for (let offset = 0; offset < text.length;) {
        let end = Math.min(offset + maxChunkSize, text.length);

        if (end < text.length) {
            const boundary = text.lastIndexOf(" ", end);
            if (boundary > offset + Math.floor(maxChunkSize / 2)) {
                end = boundary + 1;
            }
        }

        chunks.push(text.slice(offset, end));
        if (end === text.length) break;

        let nextOffset = end - overlap;
        if (overlap > 0) {
            const boundary = text.indexOf(" ", nextOffset);
            if (boundary >= nextOffset && boundary < end) {
                nextOffset = boundary + 1;
            }
        }
        offset = Math.max(offset + 1, nextOffset);
    }

    return chunks;
}

function selectPdfChunks(chunks, focus, limit = MAX_PDF_AI_CHUNKS) {
    if (!Array.isArray(chunks) || !chunks.length) return [];
    if (!Number.isInteger(limit) || limit < 1) {
        throw new Error("PDF hissələrinin sayı düzgün deyil.");
    }

    const sampleEvenly = items => {
        if (items.length <= limit) return items;
        if (limit === 1) return [items[Math.floor(items.length / 2)]];

        return Array.from({ length: limit }, (_, index) =>
            items[Math.floor(index * (items.length - 1) / (limit - 1))]
        );
    };

    const focusWords = normalizePdfSearchText(focus)
        .match(/[\p{L}\p{N}]+/gu)
        ?.filter(word =>
            word.length >= 3 &&
            !/\d/u.test(word) &&
            !PDF_FOCUS_STOP_WORDS.has(word)
        ) || [];

    let candidates = chunks.map((chunk, index) => ({ chunk, index }));
    if (focusWords.length) {
        const scoredChunks = candidates.map(item => {
            const { chunk, index } = item;
            const words = normalizePdfSearchText(chunk)
                .match(/[\p{L}\p{N}]+/gu) || [];
            const score = focusWords.reduce((total, focusWord) => {
                return total + (
                    words.some(word =>
                        word === focusWord ||
                        word.startsWith(focusWord) ||
                        focusWord.startsWith(word)
                    )
                        ? 1
                        : 0
                );
            }, 0);

            return { ...item, score };
        }).filter(item => item.score > 0);

        if (scoredChunks.length) {
            const highestScore = Math.max(
                ...scoredChunks.map(item => item.score)
            );
            const strongestMatches = scoredChunks.filter(
                item => item.score === highestScore
            );

            candidates = strongestMatches.length >= limit
                ? strongestMatches
                : scoredChunks
                    .sort((a, b) =>
                        b.score - a.score || a.index - b.index
                    )
                    .slice(0, limit * 2)
                    .sort((a, b) => a.index - b.index);
        }
    }

    const selected = sampleEvenly(candidates);
    if (selected.length >= limit || candidates.length === chunks.length) {
        return selected.map(item => item.chunk);
    }

    const selectedIndices = new Set(selected.map(item => item.index));
    const remaining = chunks
        .map((chunk, index) => ({ chunk, index }))
        .filter(item => !selectedIndices.has(item.index));
    return [...selected, ...sampleEvenly(remaining).slice(
        0,
        limit - selected.length
    )].map(item => item.chunk);
}

function parsePdfQuestionRequest(value, defaultCount) {
    const input = String(value || "").toLocaleLowerCase("az");
    const focus = input
        .match(/[\p{L}\p{N}]+/gu)
        ?.filter(word => {
            const normalized = normalizePdfSearchText(word);
            return (
                !/\d/u.test(normalized) &&
                (
                    normalized === "qeder" ||
                    !PDF_FOCUS_STOP_WORDS.has(normalized)
                )
            );
        })
        .join(" ") || "";
    const totalMatch = input.match(
        /(\d{1,2})\s*(?:suall[ıi](?:l[ıi])?|sual(?:ı|i)?|test)(?=\s|$|[,!.])/iu
    );
    let count = totalMatch ? Number(totalMatch[1]) : defaultCount;
    const openMatch = input.match(
        /(\d{1,2})\s*(?:s[ıi]|[ıi])?\s*(?:açıq|aciq|open)/iu
    );
    const choiceMatch = input.match(
        /(\d{1,2})\s*(?:s[ıi]|[ıi])?\s*(?:qapalı|qapali|seçimli|secimli|choice)/iu
    );
    const open = openMatch ? Number(openMatch[1]) : null;
    const choice = choiceMatch ? Number(choiceMatch[1]) : null;
    let questionCounts = null;

    if (open !== null || choice !== null) {
        const total = open !== null && choice !== null
            ? open + choice
            : count;
        const openCount = open !== null ? open : total - choice;
        const choiceCount = choice !== null ? choice : total - open;

        if (
            Number.isInteger(total) &&
            total >= 1 &&
            total <= 30 &&
            openCount >= 0 &&
            choiceCount >= 0 &&
            openCount + choiceCount === total
        ) {
            count = total;
            questionCounts = {
                open: openCount,
                choice: choiceCount
            };
        }
    }

    if (!Number.isInteger(count) || count < 1 || count > 30) {
        return {
            count: defaultCount,
            questionCounts: null
        };
    }

    return { count, questionCounts, focus };
}

function distributePdfQuestionCounts(questionCounts, chunkCount) {
    if (!Number.isInteger(chunkCount) || chunkCount < 1) {
        throw new Error("PDF hissələrinin sayı düzgün deyil.");
    }

    const distribution = Array.from({ length: chunkCount }, () => ({
        open: 0,
        choice: 0
    }));

    for (const type of ["open", "choice"]) {
        const count = Number(questionCounts?.[type] || 0);
        if (!Number.isInteger(count) || count < 0) {
            throw new Error("PDF sual növlərinin sayı düzgün deyil.");
        }

        for (let index = 0; index < count; index++) {
            distribution[index % chunkCount][type]++;
        }
    }

    return distribution;
}

function normalizePdfQuestions(questions, limit = 30) {
    if (!Array.isArray(questions)) {
        throw new Error("PDF materialından suallar alınmadı.");
    }

    const output = [];
    const seen = new Set();

    for (const question of questions) {
        const text = String(
            question.text || question.question_text || question.question || ""
        ).trim();
        const requestedType = String(
            question.type || question.question_type || ""
        ).toLocaleLowerCase("en");
        const rawOptions = Array.isArray(question.options)
            ? question.options
            : Array.isArray(question.choices)
                ? question.choices
                : [];
        const hasExpectedAnswer =
            Object.prototype.hasOwnProperty.call(question, "expected_answer") ||
            Object.prototype.hasOwnProperty.call(question, "expectedAnswer") ||
            Object.prototype.hasOwnProperty.call(question, "answer");
        const type = requestedType === "open" ||
            requestedType === "open-ended" ||
            requestedType === "open_ended" ||
            requestedType === "short_answer" ||
            (!rawOptions.length && hasExpectedAnswer)
            ? "open"
            : "choice";

        if (!text || !["choice", "open"].includes(type)) continue;

        const normalized = text
            .toLocaleLowerCase("az")
            .replace(/[^\p{L}\p{N}]+/gu, "");
        if (seen.has(normalized)) continue;

        if (type === "open") {
            const expectedAnswer = String(
                question.expected_answer ||
                question.expectedAnswer ||
                question.answer ||
                ""
            ).trim();
            if (expectedAnswer.length > 4000) continue;

            seen.add(normalized);
            output.push({
                text,
                type: "open",
                expected_answer: expectedAnswer,
                answerNeedsReview: Boolean(
                    question.answerNeedsReview ||
                    question.answer_needs_review ||
                    !expectedAnswer
                )
            });
        } else {
            const options = rawOptions.map(option => String(option).trim());
            const rawCorrect = question.correct ??
                question.correct_answer ??
                question.correctAnswer;
            const correctLetter = typeof rawCorrect === "string" &&
                /^[A-D]$/i.test(rawCorrect.trim())
                ? rawCorrect.trim().toUpperCase().charCodeAt(0) - 65
                : null;
            const correctOption = typeof rawCorrect === "string"
                ? options.findIndex(option =>
                    option.toLocaleLowerCase("az") ===
                    rawCorrect.trim().toLocaleLowerCase("az")
                )
                : -1;
            const correct = rawCorrect === null || rawCorrect === undefined ||
                rawCorrect === ""
                ? -1
                : correctLetter !== null
                    ? correctLetter
                    : correctOption >= 0
                        ? correctOption
                        : Number(rawCorrect);

            if (
                options.length !== 4 ||
                options.some(option => !option) ||
                (
                    correct !== -1 &&
                    (!Number.isInteger(correct) || correct < 0 || correct > 3)
                )
            ) {
                continue;
            }

            seen.add(normalized);
            output.push({
                text,
                type: "choice",
                options,
                correct,
                answerNeedsReview: Boolean(
                    question.answerNeedsReview ||
                    question.answer_needs_review ||
                    correct === -1
                )
            });
        }

        if (output.length >= limit) break;
    }

    return output;
}

module.exports = {
    PDF_CHUNK_SIZE,
    MAX_PDF_AI_CHUNKS,
    parsePdfPageRange,
    parsePdfPageRangeBounds,
    selectPdfPages,
    createPdfChunks,
    selectPdfChunks,
    parsePdfQuestionRequest,
    distributePdfQuestionCounts,
    normalizePdfQuestions
};
