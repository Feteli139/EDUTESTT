function adjustScoreForOpenAnswer(score, total, wasCorrect, isCorrect) {
    const maxScore = Math.max(0, Number(total) || 0);
    const currentScore = Math.max(
        0,
        Math.min(maxScore, Number(score) || 0)
    );

    return Math.max(
        0,
        Math.min(
            maxScore,
            currentScore + Number(Boolean(isCorrect)) -
                Number(Boolean(wasCorrect))
        )
    );
}

function redactResultForStudent(result) {
    if (!Array.isArray(result.answers)) return result;

    return {
        ...result,
        answers: result.answers.map(answer => {
            if (
                !answer ||
                typeof answer !== "object" ||
                typeof answer.is_correct !== "boolean"
            ) {
                return answer;
            }

            if (answer.type === "choice") {
                return {
                    type: "choice",
                    selected_answer: Number.isInteger(answer.selected_answer)
                        ? answer.selected_answer
                        : null
                };
            }

            return {
                type: "open",
                response: String(answer.response || ""),
                is_correct: answer.is_correct
            };
        })
    };
}

function buildResultReviewItems(questions, answers, openAnswerMarker) {
    const itemCount = Math.max(questions.length, answers.length);

    return Array.from({ length: itemCount }, (_, index) => {
        const question = questions[index] || {};
        const answer = answers[index];
        const isOpen = question.type === "open" ||
            answer?.type === "open" ||
            question.options?.[0] === openAnswerMarker;

        if (isOpen) {
            return {
                index,
                type: "open",
                question_text:
                    question.question_text ||
                    question.text ||
                    answer?.question_text ||
                    "Sual mətni bu nəticədə saxlanmayıb.",
                expected_answer: String(
                    question.expected_answer ||
                    question.options?.[1] ||
                    answer?.expected_answer ||
                    ""
                ),
                response: typeof answer === "string"
                    ? answer
                    : String(answer?.response || ""),
                is_correct: typeof answer?.is_correct === "boolean"
                    ? answer.is_correct
                    : false,
                graded_by: answer?.graded_by || "AI"
            };
        }

        return {
            index,
            type: "choice",
            question_text:
            question.question_text ||
            question.text ||
            answer?.question_text ||
            "Sual mətni bu nəticədə saxlanmayıb.",
            options: Array.isArray(question.options)
                ? question.options
            : Array.isArray(answer?.options)
                ? answer.options
                : [],
            correct_answer: Number(
            question.correct_answer ??
            question.correct ??
            answer?.correct_answer
            ),
            selected_answer: Number.isInteger(answer)
                ? answer
                : Number.isInteger(answer?.selected_answer)
                    ? answer.selected_answer
                    : null,
            is_correct: typeof answer?.is_correct === "boolean"
                ? answer.is_correct
                : Number.isInteger(answer) &&
                    answer === Number(question.correct_answer ?? question.correct),
            graded_by: answer?.graded_by || "Avtomatik"
        };
    });
}

module.exports = {
    adjustScoreForOpenAnswer,
    redactResultForStudent,
    buildResultReviewItems
};
