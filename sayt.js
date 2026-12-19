/* EduTest — sayt.js */

let selectedRole = "teacher";
let currentUser = null;

let allStudents = [];
let allTests = [];
let allResults = [];
let allLeaderboard = [];
let leaderboardPeriod = "monthly";
let leaderboardError = "";
let leaderboardLoading = false;
let leaderboardCurrentRank = null;
let leaderboardRequestId = 0;

let questionCount = 0;
let passageCount = 0;
let currentTest = null;

let testSubmitting = false;
let violationCount = 0;
let timerInterval = null;
let testDeadline = null;
let violationBusy = false;
let lastViolationTime = 0;

const $ = id => document.getElementById(id);

/* =========================
   API
========================= */

async function api(url, method = "GET", body = null) {
    const options = {
        method,
        credentials: "same-origin",
        headers: {}
    };

    if (body !== null) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }

    let response;

    try {
        response = await fetch("/api" + url, options);
    } catch (error) {
        throw new Error("Serverə qoşulmaq mümkün olmadı. İnternet və serveri yoxla.");
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            data.message ||
            data.error ||
            `Server xətası: ${response.status}`
        );
    }

    return data;
}

/* =========================
   MESAJLAR
========================= */

function message(id, text, error = false) {
    const el = $(id);
    if (!el) return;

    el.textContent = text;
    el.style.color = error ? "#dc2626" : "#16a34a";
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[c]);
}

/* =========================
   GİRİŞ
========================= */

function showLogin(role = "teacher") {
    selectedRole = role;

    $("publicPage")?.classList.remove("hidden");
    $("dashboard")?.classList.add("hidden");
    $("header")?.classList.remove("hidden");
    $("about")?.classList.remove("hidden");

    $("login")?.scrollIntoView({ behavior: "smooth" });

    $("teacherTab")?.classList.toggle("active", role === "teacher");
    $("studentTab")?.classList.toggle("active", role === "student");

    if ($("loginTitle")) {
        $("loginTitle").textContent =
            role === "teacher" ? "Müəllim kabineti" : "Şagird kabineti";
    }

    if ($("loginDescription")) {
        $("loginDescription").textContent =
            role === "teacher"
                ? "Müəllim hesabınıza daxil olun."
                : "Müəllimin verdiyi istifadəçi adı və şifrə ilə daxil olun.";
    }

    if ($("usernameLabel")) {
        $("usernameLabel").textContent =
            role === "teacher"
                ? "Müəllim istifadəçi adı"
                : "Şagird istifadəçi adı və ya ad-soyad";
    }

    if ($("username")) {
        $("username").placeholder =
            role === "teacher"
                ? "İstifadəçi adı"
                : "İstifadəçi adı və ya ad-soyad";
    }

    message("loginMessage", "");
}

$("loginForm")?.addEventListener("submit", async event => {
    event.preventDefault();

    const username = $("username")?.value.trim();
    const password = $("password")?.value || "";

    if (!username || !password) {
        return message("loginMessage", "Məlumatları doldur!", true);
    }

    const button = $("loginButton");

    if (button) {
        button.disabled = true;
        button.textContent = "Yoxlanılır...";
    }

    try {
        const data = await api("/login", "POST", {
            username,
            password,
            role: selectedRole
        });

        currentUser = data.user;

        await openDashboard();

    } catch (error) {
        message("loginMessage", error.message, true);

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "Daxil ol →";
        }
    }
});

/* =========================
   PANEL
========================= */

async function openDashboard() {
    $("publicPage")?.classList.add("hidden");
    $("header")?.classList.add("hidden");
    $("dashboard")?.classList.remove("hidden");
    $("about")?.classList.add("hidden");

    if ($("userName")) {
        $("userName").textContent =
            currentUser?.full_name ||
            currentUser?.username ||
            "İstifadəçi";
    }

    if ($("userRole")) {
        $("userRole").textContent =
            currentUser?.role === "teacher" ? "Müəllim" : "Şagird";
    }

    const teacher = currentUser?.role === "teacher";

    $("studentsNav")?.classList.toggle("hidden", !teacher);
    $("studentTestsNav")?.classList.toggle("hidden", teacher);
    $("studentResultsNav")?.classList.toggle("hidden", teacher);

    // Müəllimə aid olan düymələr şagird üçün gizlədilir.
    document.querySelectorAll(".teacher-only").forEach(el => {
        el.classList.toggle("hidden", !teacher);
    });
    document.querySelectorAll(".student-only").forEach(el => {
        el.classList.toggle("hidden", teacher);
    });

    $("createClassBox")?.classList.add("hidden");
    $("classesNav")?.classList.add("hidden");
    $("classesSection")?.classList.add("hidden");

    $("createStudentBox")?.classList.toggle("hidden", !teacher);
    $("aiGeneratorBox")?.classList.toggle("hidden", !teacher);

    if ($("currentDate")) {
        $("currentDate").textContent =
            new Date().toLocaleDateString("az-AZ", {
                day: "numeric",
                month: "long",
                year: "numeric"
            });
    }

    await refreshData();

    showSection(teacher ? "overview" : "studentTests");
}

/* =========================
   MƏLUMATLARI YENİLƏ
========================= */

async function refreshData() {
    try {
        const teacher = currentUser?.role === "teacher";
        const [tests, results, students] = await Promise.all([
            api("/tests"),
            api("/results"),
            teacher ? api("/students") : Promise.resolve({ students: [] }),
            loadLeaderboard()
        ]);

        allTests = tests.tests || [];
        allResults = results.results || [];
        allStudents = students.students || [];

        // Şagirdin yarımçıq qalmış aktiv testi varsa, avtomatik davam etdir.
        if (
            currentUser?.role === "student" &&
            tests.active_attempt &&
            !currentTest &&
            !testSubmitting
        ) {
            const activeTest = allTests.find(
                t => t.id === tests.active_attempt.test_id
            );

            if (activeTest) {
                await startTest(activeTest.id);
            }
        }

        renderAll();

    } catch (error) {
        alert("Məlumatları yükləmək mümkün olmadı: " + error.message);
    }
}

async function loadLeaderboard() {
    const requestId = ++leaderboardRequestId;
    leaderboardError = "";
    leaderboardLoading = true;
    renderLeaderboard();

    try {
        const data = await api(
            "/leaderboard?period=" + encodeURIComponent(leaderboardPeriod)
        );

        if (requestId !== leaderboardRequestId) return;

        allLeaderboard = data.entries || [];
        leaderboardCurrentRank = data.current_student_rank ?? null;
    } catch (error) {
        if (requestId !== leaderboardRequestId) return;

        allLeaderboard = [];
        leaderboardCurrentRank = null;
        leaderboardError = error.message;
    }

    leaderboardLoading = false;
    renderLeaderboard();
}

async function changeLeaderboardPeriod() {
    const period = $("leaderboardPeriod")?.value;

    if (!["monthly", "overall"].includes(period)) return;

    leaderboardPeriod = period;
    await loadLeaderboard();
}

function renderAll() {
    if ($("studentCount")) {
        $("studentCount").textContent = allStudents.length;
    }

    if ($("classCount")) {
        $("classCount").textContent = "—";
    }

    if ($("testCount")) {
        $("testCount").textContent = allTests.length;
    }

    if ($("resultCount")) {
        $("resultCount").textContent = allResults.length;
    }

    // Orta uğur göstəricisi (müəllim üçün)
    if ($("averageScore")) {
        const scored = allResults.filter(
            r => Number(r.total) > 0
        );

        if (scored.length) {
            const avg =
                scored.reduce(
                    (sum, r) => sum + (Number(r.score) / Number(r.total)) * 100,
                    0
                ) / scored.length;

            $("averageScore").textContent = Math.round(avg) + "%";
        } else {
            $("averageScore").textContent = "—";
        }
    }

    renderStudents();
    renderTests();
    renderResults();
    renderRecentActivity();
    renderStudentResults();
    renderStudentTests();
    renderLeaderboard();
}

function renderRecentActivity() {
    const container = $("recentActivity");
    if (!container) return;

    const recent = allResults
        .slice()
        .sort((left, right) => {
            const leftDate = new Date(
                left.created_at || left.started_at || 0
            ).getTime();
            const rightDate = new Date(
                right.created_at || right.started_at || 0
            ).getTime();

            return (Number.isFinite(rightDate) ? rightDate : 0) -
                (Number.isFinite(leftDate) ? leftDate : 0);
        })
        .slice(0, 5);

    if (!recent.length) {
        container.innerHTML =
            '<p class="empty-state">Hələ fəaliyyət yoxdur.</p>';
        return;
    }

    container.innerHTML = recent.map(result => {
        const date = new Date(
            result.created_at || result.started_at || ""
        );
        const dateText = Number.isFinite(date.getTime())
            ? date.toLocaleString("az-AZ", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit"
            })
            : "";

        return `
            <article class="activity-item">
                <div class="activity-item-info">
                    <strong>${escapeHTML(result.student_name || "Şagird")}</strong>
                    <span>${escapeHTML(result.test_title || "Test")}</span>
                </div>
                <div class="activity-item-meta">
                    <strong>${escapeHTML(result.score ?? 0)} / ${escapeHTML(result.total ?? 0)}</strong>
                    ${
                        dateText
                            ? `<time datetime="${escapeHTML(date.toISOString())}">${escapeHTML(dateText)}</time>`
                            : ""
                    }
                </div>
            </article>
        `;
    }).join("");
}

/* =========================
   BÖLMƏLƏR
========================= */

function showSection(section) {
    document.querySelectorAll(".content-section").forEach(el => {
        el.classList.add("hidden");
    });

    const target = $(section + "Section");

    if (target) {
        target.classList.remove("hidden");
    }

    document.querySelectorAll("[data-section]").forEach(btn => {
        btn.classList.toggle(
            "active",
            btn.dataset.section === section
        );
    });

    const titles = {
        overview: "Ana səhifə",
        students: "Şagirdlər",
        tests: "Testlər",
        createTest: "Test yarat",
        results: "Nəticələr",
        studentTests: "Testlərim",
        studentResults: "Nəticələrim",
        leaderboard: "Liderlik cədvəli"
    };

    if ($("sectionTitle")) {
        $("sectionTitle").textContent = titles[section] || "EduTest";
    }
}

function formatLeaderboardPercentage(value) {
    return Number(value || 0).toLocaleString("az-AZ", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
    }) + "%";
}

function renderLeaderboard() {
    const rows = $("leaderboardRows");
    const messageEl = $("leaderboardMessage");
    const notice = $("leaderboardNotice");

    if (!rows) return;

    if ($("leaderboardPeriod")) {
        $("leaderboardPeriod").value = leaderboardPeriod;
    }

    if ($("leaderboardHeading")) {
        $("leaderboardHeading").textContent = leaderboardPeriod === "monthly"
            ? "Aylıq liderlər (" + new Date().toLocaleDateString("az-AZ", {
                month: "long",
                year: "numeric"
            }) + ")"
            : "Ümumi liderlər";
    }

    if (messageEl) {
        messageEl.textContent = leaderboardError
            ? "Liderlik cədvəlini yükləmək mümkün olmadı: " + leaderboardError
            : leaderboardLoading
                ? "Liderlik cədvəli yüklənir..."
                : "";
        messageEl.classList.toggle("error", Boolean(leaderboardError));
    }

    if (notice) {
        if (currentUser?.role === "student") {
            if (leaderboardCurrentRank === null) {
                notice.textContent = "Bu dövrdə nəticən olmadığı üçün sıralaman hələ hesablanmayıb.";
            } else if (leaderboardCurrentRank > 10) {
                notice.textContent =
                    `Sıralamada yerin: ${leaderboardCurrentRank}. İlk 10-dan kənarda olduğun üçün şəxsi nəticən də göstərilir.`;
            } else {
                notice.textContent = `Sıralamada yerin: ${leaderboardCurrentRank}.`;
            }
        } else {
            notice.textContent = "Sıralama yalnız bu müəllimin şagirdləri üzrə hesablanır.";
        }
    }

    if (leaderboardError) {
        rows.innerHTML = "";
        return;
    }

    if (!allLeaderboard.length) {
        rows.innerHTML =
            '<tr><td colspan="3" class="leaderboard-empty">Bu dövr üçün nəticə yoxdur.</td></tr>';
        return;
    }

    rows.innerHTML = allLeaderboard.map(entry => {
        const rank = Number(entry.rank);
        const rankClass = rank === 1
            ? "rank-gold"
            : rank === 2
                ? "rank-silver"
                : rank === 3
                    ? "rank-bronze"
                    : "";
        const percentage = Number(entry.average_percentage || 0);
        const progress = Math.max(
            0,
            Math.min(100, Number.isFinite(percentage) ? percentage : 0)
        );
        const isCurrentStudent =
            currentUser?.role === "student" &&
            entry.student_id === currentUser.id;

        return `
            <tr${isCurrentStudent ? ' class="current-student"' : ""}>
                <td>
                    <span class="leaderboard-rank ${rankClass}">
                        ${Number.isFinite(rank) && rank > 0 ? `#${rank}` : "—"}
                    </span>
                </td>
                <td>
                    <span class="leaderboard-student-name">${escapeHTML(entry.student_name || "Şagird")}</span>
                    ${isCurrentStudent ? ' <span class="you-badge">Sən</span>' : ""}
                </td>
                <td>
                    <div class="leaderboard-score">
                        <span class="leaderboard-score-value">${formatLeaderboardPercentage(percentage)}</span>
                        <span class="leaderboard-score-track" aria-hidden="true">
                            <span style="width: ${progress}%"></span>
                        </span>
                    </div>
                </td>
            </tr>
        `;
    }).join("");
}

/* =========================
   ÇIXIŞ
========================= */

async function logout() {
    stopTestTimer();
    removeExitDetection();

    currentTest = null;
    testSubmitting = false;
    violationBusy = false;
    violationCount = 0;

    try {
        await api("/logout", "POST");
    } catch (error) {
        console.warn(error);
    }

    currentUser = null;

    $("dashboard")?.classList.add("hidden");
    $("header")?.classList.remove("hidden");
    $("publicPage")?.classList.remove("hidden");

    showLogin("teacher");
}

/* =========================
   ŞAGİRDLƏR
========================= */

function ensureStudentTools() {
    const list = $("studentsList");

    if (!list || $("studentSearchBox")) return;

    const box = document.createElement("div");

    box.id = "studentSearchBox";
    box.className = "item-card student-search-tools";

    box.innerHTML = `
        <h3>Şagird axtar və sil</h3>

        <input
            id="studentDeleteUsername"
            type="text"
            placeholder="Şagirdin istifadəçi adını yaz"
        >

        <button
            type="button"
            class="delete-btn"
            id="deleteStudentByUsernameBtn"
        >
            İstifadəçi adına görə sil
        </button>

        <p id="studentDeleteMessage"></p>
    `;

    list.parentNode.insertBefore(box, list);

    $("deleteStudentByUsernameBtn")?.addEventListener(
        "click",
        deleteStudentByUsername
    );
}

async function createStudent() {
    const full_name = $("studentName")?.value.trim();
    const password = $("studentPassword")?.value || "";

    const gradeRaw = $("studentGrade")?.value;

    const grade =
        gradeRaw === undefined || gradeRaw === ""
            ? null
            : Number(gradeRaw);

    if (!full_name || !password) {
        return alert("Şagirdin adını və şifrəsini daxil et!");
    }

    if (password.length < 6) {
        return alert("Şifrə ən azı 6 simvol olmalıdır.");
    }

    if (
        grade !== null &&
        (!Number.isInteger(grade) || grade < 0 || grade > 11)
    ) {
        return alert("Sinif 0–11 arasında olmalıdır.");
    }

    try {
        const data = await api("/students", "POST", {
            full_name,
            password,
            grade
        });

        if ($("studentName")) $("studentName").value = "";
        if ($("studentPassword")) $("studentPassword").value = "";
        if ($("studentGrade")) $("studentGrade").value = "";

        await refreshData();

        alert(
            `Şagird yaradıldı.\nİstifadəçi adı: ${data.student.username}\nBu adı şagirdə ver.`
        );

    } catch (error) {
        alert(error.message);
    }
}

function renderStudents() {
    const container = $("studentsList");

    if (!container) return;

    ensureStudentTools();

    if (!allStudents.length) {
        container.innerHTML =
            '<p class="empty-state">Hələ şagird yoxdur.</p>';
        return;
    }

    container.innerHTML = allStudents.map(s => `
        <div class="item-card">
            <h3>👨‍🎓 ${escapeHTML(s.full_name)}</h3>

            <p>
                İstifadəçi adı:
                <strong>${escapeHTML(s.username)}</strong>
            </p>

            <p>
                Sinif:
                ${
                    s.grade === null || s.grade === undefined
                        ? "Qeyd edilməyib"
                        : escapeHTML(s.grade) + "-ci sinif"
                }
            </p>

            <button
                class="delete-btn"
                type="button"
                data-delete-student="${escapeHTML(s.id)}"
            >
                🗑 Sil
            </button>
        </div>
    `).join("");

    container.querySelectorAll("[data-delete-student]").forEach(button => {
        button.addEventListener("click", () => {
            const id = button.dataset.deleteStudent;
            const student = allStudents.find(s => String(s.id) === id);

            if (student) {
                deleteStudent(student.id, student.full_name);
            }
        });
    });
}

async function deleteStudent(studentId, studentName = "şagird") {
    if (!confirm(
        `${studentName} adlı şagirdin hesabını və bütün test nəticələrini silmək istəyirsən? Bu əməliyyat geri qaytarılmayacaq.`
    )) {
        return;
    }

    try {
        await api(
            "/students/" + encodeURIComponent(studentId),
            "DELETE"
        );

        await refreshData();

        alert("Şagird hesabı və test nəticələri silindi.");

    } catch (error) {
        alert(error.message);
    }
}

async function deleteStudentByUsername() {
    const username = $("studentDeleteUsername")?.value.trim();

    if (!username) {
        return message(
            "studentDeleteMessage",
            "İstifadəçi adını daxil et.",
            true
        );
    }

    const student = allStudents.find(s =>
        String(s.username).toLowerCase() === username.toLowerCase()
    );

    if (!student) {
        return message(
            "studentDeleteMessage",
            "Bu istifadəçi adı ilə şagird tapılmadı.",
            true
        );
    }

    await deleteStudent(student.id, student.full_name);

    if ($("studentDeleteUsername")) {
        $("studentDeleteUsername").value = "";
    }
}

/* =========================
   SUAL YARATMA
========================= */

function addQuestion(data = {}) {
    const container = $("questionsContainer");

    if (!container) return;

    const id = ++questionCount;
    const text = data.text || data.question_text || "";
    const type = data.type === "open" || data.question_type === "open"
        ? "open"
        : "choice";
    const options = Array.isArray(data.options)
        ? data.options
        : ["", "", "", ""];
    const expectedAnswer = data.expected_answer || data.expectedAnswer || "";
    const correct = Number.isInteger(data.correct)
        ? data.correct
        : Number.isInteger(data.correct_answer)
            ? data.correct_answer
            : -1;
    const card = document.createElement("div");

    card.className = "item-card question-card";
    card.id = "question-" + id;
    card.dataset.questionType = type;
    card.dataset.answerNeedsReview = String(
        Boolean(data.answerNeedsReview || data.answer_needs_review)
    );
    card.dataset.choiceState = JSON.stringify({
        options,
        correct,
        answerNeedsReview: Boolean(
            data.answerNeedsReview || data.answer_needs_review
        )
    });
    card.dataset.openState = JSON.stringify({
        expectedAnswer,
        answerNeedsReview: Boolean(
            data.answerNeedsReview || data.answer_needs_review
        )
    });

    card.innerHTML = `
        <div class="question-header">
            <h3>Sual ${id}</h3>

            <label class="question-type-control">
                Növ
                <select
                    class="question-type-select"
                    onchange="changeQuestionType(${id}, this.value)"
                >
                    <option value="choice" ${type === "choice" ? "selected" : ""}>Seçimli</option>
                    <option value="open" ${type === "open" ? "selected" : ""}>Açıq</option>
                </select>
            </label>

            <button
                class="delete-btn"
                type="button"
                onclick="removeQuestion(${id})"
            >
                🗑 Sil
            </button>
        </div>

        <textarea
            class="question-text"
            placeholder="Sualın mətnini yaz"
        >${escapeHTML(text)}</textarea>

        <div class="question-type-fields">
            ${questionTypeFields(id, type, options, correct, expectedAnswer)}
        </div>

        <small class="answer-review-note" ${card.dataset.answerNeedsReview === "true" ? "" : "hidden"}>
            AI cavabı dəqiqləşdirə bilmədi. Testi saxlamazdan əvvəl cavabı yoxla.
        </small>
    `;

    container.appendChild(card);
}

function questionTypeFields(id, type, options, correct, expectedAnswer) {
    if (type === "open") {
        return `
            <label class="expected-answer-field">
                Etalon cavab (AI yoxlaması üçün)
                <textarea
                    class="expected-answer"
                    maxlength="4000"
                    oninput="markQuestionAnswerReviewed(${id})"
                >${escapeHTML(expectedAnswer)}</textarea>
            </label>
        `;
    }

    return `
        <div class="options-list">
            ${[0, 1, 2, 3].map(index => `
                <div class="option-row">
                    <input
                        type="radio"
                        name="correct-${id}"
                        value="${index}"
                        onchange="markQuestionAnswerReviewed(${id})"
                        ${correct === index ? "checked" : ""}
                    >

                    <input
                        class="option-input"
                        data-index="${index}"
                        placeholder="${String.fromCharCode(65 + index)} variantı"
                        value="${escapeHTML(options[index] || "")}"
                    >
                </div>
            `).join("")}
        </div>
    `;
}

function changeQuestionType(id, type) {
    const card = $("question-" + id);
    if (!card || !["choice", "open"].includes(type)) return;

    const currentType = card.dataset.questionType;
    if (currentType === type) return;

    if (currentType === "choice") {
        card.dataset.choiceState = JSON.stringify({
            options: [...card.querySelectorAll(".option-input")]
                .map(input => input.value),
            correct: Number(
                card.querySelector('input[type="radio"]:checked')?.value ?? -1
            ),
            answerNeedsReview: card.dataset.answerNeedsReview === "true"
        });
    } else {
        card.dataset.openState = JSON.stringify({
            expectedAnswer: card.querySelector(".expected-answer")?.value || "",
            answerNeedsReview: card.dataset.answerNeedsReview === "true"
        });
    }

    const state = JSON.parse(card.dataset[`${type}State`] || "{}");
    card.dataset.questionType = type;
    card.dataset.answerNeedsReview = String(
        Boolean(state.answerNeedsReview)
    );
    card.querySelector(".question-type-fields").innerHTML =
        questionTypeFields(
            id,
            type,
            state.options || ["", "", "", ""],
            Number.isInteger(state.correct) ? state.correct : -1,
            state.expectedAnswer || ""
        );
    card.querySelector(".answer-review-note").hidden =
        card.dataset.answerNeedsReview !== "true";
}

function markQuestionAnswerReviewed(id) {
    const card = $("question-" + id);
    if (!card) return;

    card.dataset.answerNeedsReview = "false";
    const note = card.querySelector(".answer-review-note");
    if (note) note.hidden = true;
}

function removeQuestion(id) {
    $("question-" + id)?.remove();
}

function collectQuestions() {
    const questions = [];

    for (const card of document.querySelectorAll(".question-card")) {
        const text = card.querySelector(".question-text")?.value.trim();
        const type = card.dataset.questionType || "choice";

        if (!text) {
            throw new Error("Bütün sualların mətnini doldur.");
        }

        if (type === "open") {
            const expectedAnswer =
                card.querySelector(".expected-answer")?.value.trim();

            if (!expectedAnswer) {
                throw new Error(
                    "Hər açıq sual üçün etalon cavab daxil et."
                );
            }

            questions.push({
                question_text: text,
                type: "open",
                expected_answer: expectedAnswer
            });
            continue;
        }

        const options = [
            ...card.querySelectorAll(".option-input")
        ].map(x => x.value.trim());

        const selected = card.querySelector(
            'input[type="radio"]:checked'
        );

        if (options.length !== 4 || options.some(x => !x)) {
            throw new Error(
                "Bütün sualları və 4 cavab variantını doldur."
            );
        }

        if (!selected) {
            throw new Error("Hər sual üçün düzgün cavabı seç.");
        }

        questions.push({
            question_text: text,
            options,
            correct: Number(selected.value)
        });
    }

    if (!questions.length) {
        throw new Error("Ən azı bir sual əlavə et.");
    }

    return questions;
}

/* =========================
   MƏTN ÜZRƏ TEST YARATMA
========================= */

function changeTestFormat(format) {
    $("regularTestBuilder")?.classList.toggle("hidden", format === "passage");
    $("passageTestBuilder")?.classList.toggle("hidden", format !== "passage");
}

function addPassage(data = {}) {
    const container = $("passagesContainer");
    if (!container) return;

    const id = ++passageCount;
    const card = document.createElement("div");
    card.className = "item-card passage-card";
    card.id = `passage-${id}`;
    card.innerHTML = `
        <div class="question-header">
            <h3>Mətn ${id}</h3>
            <button class="delete-btn" type="button" onclick="removePassage(${id})">🗑 Sil</button>
        </div>
        <div class="field-group">
            <label>Başlıq</label>
            <input class="passage-title" type="text" maxlength="500" value="${escapeHTML(data.title || "")}" placeholder="Mətnin başlığı">
        </div>
        <div class="field-group">
            <label>Mətn</label>
            <textarea class="passage-content" rows="12" maxlength="30000" placeholder="Mətni burada yaz...">${escapeHTML(data.content || "")}</textarea>
        </div>
        <div class="field-group">
            <label>Şəkil ünvanı (URL, istəyə bağlı)</label>
            <input class="passage-image" type="url" maxlength="4000" value="${escapeHTML(data.image_url || "")}" placeholder="https://...">
        </div>
        <div class="field-group">
            <label>Şəkil faylı (maksimum 1 MB)</label>
            <input class="passage-image-file" type="file" accept="image/png,image/jpeg,image/webp">
        </div>
        <div class="question-header">
            <h4>Mətn sualları</h4>
            <button class="secondary-btn" type="button" onclick="addPassageQuestion(${id})">+ Sual əlavə et</button>
        </div>
        <div class="passage-questions"></div>
    `;
    container.appendChild(card);

    const questions = Array.isArray(data.questions) ? data.questions : [];
    questions.forEach(question => addPassageQuestion(id, question));
}

function removePassage(id) {
    $(`passage-${id}`)?.remove();
}

function addPassageQuestion(passageId, data = {}) {
    const passage = $(`passage-${passageId}`);
    const container = passage?.querySelector(".passage-questions");
    if (!container) return;

    const id = `p${passageId}-q${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const type = data.question_type === "open" || data.type === "open" ? "open" : "mcq";
    const options = Array.isArray(data.options) ? data.options : ["", ""];
    const points = Number(data.points) || 1;
    const correct = data.correct_answer || "";
    const card = document.createElement("div");
    card.className = "item-card passage-question-card";
    card.dataset.questionId = id;
    card.dataset.questionType = type;
    card.innerHTML = `
        <div class="question-header">
            <label>Sual növü
                <select class="passage-question-type" onchange="changePassageQuestionType(this)">
                    <option value="mcq" ${type === "mcq" ? "selected" : ""}>Qapalı</option>
                    <option value="open" ${type === "open" ? "selected" : ""}>Açıq</option>
                </select>
            </label>
            <label>Bal
                <input class="passage-question-points" type="number" min="0.01" max="100" step="0.01" value="${points}">
            </label>
            <button class="delete-btn" type="button" onclick="this.closest('.passage-question-card').remove()">🗑 Sil</button>
        </div>
        <textarea class="passage-question-text" rows="3" placeholder="Sualın mətnini yaz">${escapeHTML(data.question_text || data.text || "")}</textarea>
        <div class="passage-question-fields"></div>
    `;
    container.appendChild(card);
    renderPassageQuestionFields(card, type, options, correct);
}

function changePassageQuestionType(select) {
    const card = select.closest(".passage-question-card");
    card.dataset.questionType = select.value;
    renderPassageQuestionFields(card, select.value, ["", ""], "");
}

function renderPassageQuestionFields(card, type, options, correct) {
    const fields = card.querySelector(".passage-question-fields");
    if (type === "open") {
        fields.innerHTML = `
            <label>Etalon cavab
                <textarea class="passage-open-answer" rows="3" maxlength="4000" placeholder="Açıq sualın düzgün cavabı">${escapeHTML(correct || "")}</textarea>
            </label>`;
        return;
    }

    const normalized = options.length >= 2 ? options.slice(0, 6) : ["", ""];
    fields.innerHTML = `
        <div class="passage-option-toolbar">
            <button type="button" class="secondary-btn passage-option-count" data-count="2">2 variant</button>
            <button type="button" class="secondary-btn passage-option-count" data-count="4">4 variant</button>
            <button type="button" class="secondary-btn passage-option-count" data-count="6">6 variant</button>
        </div>
        <div class="options-list passage-options">
            ${normalized.map((option, index) => `
                <div class="option-row">
                    <input type="radio" name="passage-${card.dataset.questionId}" value="${index}" ${correct && correct === option ? "checked" : ""}>
                    <input class="passage-option-input" data-index="${index}" value="${escapeHTML(option)}" placeholder="${String.fromCharCode(65 + index)} variantı">
                </div>`).join("")}
        </div>`;
    fields.querySelectorAll(".passage-option-count").forEach(button => {
        button.addEventListener("click", () => {
            const count = Number(button.dataset.count);
            const current = [...fields.querySelectorAll(".passage-option-input")].map(input => input.value);
            const next = Array.from({ length: count }, (_, index) => current[index] || "");
            renderPassageQuestionFields(card, "mcq", next, "");
        });
    });
}

async function collectPassages() {
    const cards = [...document.querySelectorAll(".passage-card")];
    if (!cards.length) throw new Error("Ən azı bir mətn əlavə et.");
    return Promise.all(cards.map(async card => {
        const title = card.querySelector(".passage-title")?.value.trim();
        const content = card.querySelector(".passage-content")?.value.trim();
        let imageUrl = card.querySelector(".passage-image")?.value.trim();
        const imageFile = card.querySelector(".passage-image-file")?.files?.[0];
        if (imageFile) {
            if (imageFile.size > 1024 * 1024) {
                throw new Error("Mətn şəkli 1 MB-dan böyük ola bilməz.");
            }
            imageUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ""));
                reader.onerror = () => reject(new Error("Şəkil faylı oxunmadı."));
                reader.readAsDataURL(imageFile);
            });
        }
        if (!title || !content) throw new Error("Hər mətnin başlığını və mətnini doldur.");

        const questionCards = [...card.querySelectorAll(".passage-question-card")];
        if (!questionCards.length || questionCards.length > 30) {
            throw new Error("Hər mətnə 1–30 sual əlavə et.");
        }
        const questions = questionCards.map(questionCard => {
            const questionText = questionCard.querySelector(".passage-question-text")?.value.trim();
            const points = Number(questionCard.querySelector(".passage-question-points")?.value);
            if (!questionText) throw new Error("Bütün mətn suallarının mətnini doldur.");
            if (!Number.isFinite(points) || points < 0.01 || points > 100) {
                throw new Error("Hər sualın balı 0.01–100 arasında olmalıdır.");
            }
            if (questionCard.dataset.questionType === "open") {
                const expectedAnswer = questionCard.querySelector(".passage-open-answer")?.value.trim();
                if (!expectedAnswer) throw new Error("Hər açıq sual üçün etalon cavab yaz.");
                return { question_text: questionText, question_type: "open", options: null, correct_answer: expectedAnswer, points };
            }
            const options = [...questionCard.querySelectorAll(".passage-option-input")].map(input => input.value.trim());
            const selected = questionCard.querySelector(".passage-options input[type=\"radio\"]:checked");
            if (options.length < 2 || options.length > 6 || options.some(option => !option)) {
                throw new Error("Qapalı sualda 2–6 doldurulmuş cavab variantı olmalıdır.");
            }
            if (!selected) throw new Error("Hər qapalı sual üçün düzgün cavabı seç.");
            return { question_text: questionText, question_type: "mcq", options, correct_answer: options[Number(selected.value)], points };
        });
        return { title, content, image_url: imageUrl || null, questions };
    }));
}

async function generatePassageWithAI() {
    const message = $("passageAiMessage");
    if (message) message.textContent = "";
    const topic = $("passageAiTopic")?.value.trim();
    if (!topic) return alert("Mövzunu yaz.");
    const button = $("passageAiGenerateButton");
    if (button) { button.disabled = true; button.textContent = "Yaradılır..."; }
    try {
        const data = await api("/ai/generate-passage", "POST", {
            topic,
            grade: Number($("passageAiGrade")?.value || 0),
            language: $("passageAiLanguage")?.value || "az",
            length: $("passageAiLength")?.value || "medium",
            count: Number($("passageAiCount")?.value || 10),
            questionType: $("passageAiType")?.value || "mixed"
        });
        if (!data.passage) throw new Error("AI mətn qaytarmadı.");
        addPassage(data.passage);
        if (message) message.textContent = "AI mətn və suallarını yaradıb redaktora əlavə etdi.";
    } catch (error) {
        if (message) message.textContent = error.message;
    } finally {
        if (button) { button.disabled = false; button.textContent = "✦ Mətn və suallar yarat"; }
    }
}

/* =========================
   TEST YARATMA
========================= */

async function createTest() {
    const title = $("testTitle")?.value.trim();

    const durationRaw =
        $("testDuration")?.value ??
        $("testTimeLimit")?.value ??
        "0";

    const duration_minutes =
        durationRaw === "" || durationRaw === "0"
            ? null
            : Number(durationRaw);

    if (!title) {
        return alert("Testin adını yaz!");
    }

    if (
        duration_minutes !== null &&
        (
            !Number.isInteger(duration_minutes) ||
            duration_minutes < 1 ||
            duration_minutes > 600
        )
    ) {
        return alert(
            "Vaxt 1–600 dəqiqə arasında olmalıdır və ya limitsiz seçilməlidir."
        );
    }

    try {
        const format = document.querySelector(
            'input[name="testFormat"]:checked'
        )?.value || "regular";

        if (format === "passage") {
            const passages = await collectPassages();
            await api("/tests", "POST", {
                title,
                passages,
                duration_minutes
            });
        } else {
            const questions = collectQuestions();
            await api("/tests", "POST", {
                title,
                questions,
                duration_minutes
            });
        }

        $("testTitle").value = "";
        $("questionsContainer").innerHTML = "";
        $("passagesContainer").innerHTML = "";

        questionCount = 0;
        passageCount = 0;

        await refreshData();

        alert("Test yadda saxlanıldı! İndi dərc edə bilərsən.");
        showSection("tests");

    } catch (error) {
        alert(error.message);
    }
}

/* =========================
   TEST DƏRCİ
========================= */

async function publishTest(id) {
    if (!confirm("Testi dərc etmək istəyirsən?")) return;

    try {
        await api(`/tests/${encodeURIComponent(id)}/publish`, "POST");

        await refreshData();

        alert("Test dərc edildi!");

    } catch (error) {
        alert(error.message);
    }
}

function isTestExpired(test) {
    if (test.status !== "published") return false;

    if (!test.expires_at) return false;

    const expiry = new Date(test.expires_at).getTime();

    return Number.isFinite(expiry) && expiry <= Date.now();
}

/* =========================
   TESTLƏRİ GÖSTƏR
========================= */

function renderTests() {
    const c = $("testsList");

    if (!c) return;

    if (!allTests.length) {
        c.innerHTML =
            '<p class="empty-state">Hələ test yaradılmayıb.</p>';
        return;
    }

    c.innerHTML = allTests.map(t => `
        <div class="item-card">
            <h3>📝 ${escapeHTML(t.title)}</h3>

            <p>Status: ${escapeHTML(t.status || "Hazırlanır")}</p>

            <p>Sual sayı: ${Number(t.question_count || 0)}</p>

            <p>
                İstifadə:
                ${
                    Number(t.attempt_count || 0) > 0
                        ? `${Number(t.attempt_count)} başlanmış cəhd`
                        : "Hələ işlənməyib"
                }
            </p>

            <p>
                Vaxt:
                ${
                    t.duration_minutes
                        ? Number(t.duration_minutes) + " dəqiqə"
                        : "Limitsiz"
                }
            </p>

            ${
                t.expires_at
                    ? `<p>Son tarix: ${escapeHTML(
                        new Date(t.expires_at).toLocaleString("az-AZ")
                    )}</p>`
                    : ""
            }

            ${
                t.status === "draft"
                    ? `
                        <button
                            class="primary-btn"
                            onclick="publishTest('${escapeHTML(t.id)}')"
                        >
                            🚀 Dərc et
                        </button>
                    `
                    : ""
            }

            <button
                type="button"
                class="delete-btn test-delete-btn"
                data-delete-test="${escapeHTML(t.id)}"
            >
                Testi sil
            </button>
        </div>
    `).join("");

    c.querySelectorAll("[data-delete-test]").forEach(button => {
        button.addEventListener("click", () => {
            const test = allTests.find(
                item => String(item.id) === button.dataset.deleteTest
            );
            if (test) deleteTest(test);
        });
    });
}

async function deleteTest(test) {
    const warning = Number(test.attempt_count || 0) > 0
        ? ` Bu testin ${Number(test.attempt_count)} cəhdi və nəticələri də silinəcək.`
        : "";

    if (!confirm(`"${test.title}" testini silmək istəyirsən?${warning}`)) {
        return;
    }

    try {
        await api(`/tests/${encodeURIComponent(test.id)}`, "DELETE");
        await refreshData();
        alert("Test və ona aid nəticələr silindi.");
    } catch (error) {
        alert(error.message);
    }
}

/* =========================
   NƏTİCƏLƏR
========================= */

function renderResults() {
    const c = $("resultsList");

    if (!c) return;

    const studentFilter = $("resultStudentFilter");
    const testFilter = $("resultTestFilter");
    const selectedStudent = studentFilter?.value || "";
    const selectedTest = testFilter?.value || "";
    const students = new Map();
    const tests = new Map();

    for (const result of allResults) {
        students.set(
            String(result.student_id),
            result.student_name || "Şagird"
        );
        tests.set(
            String(result.test_id),
            result.test_title || "Test"
        );
    }

    if (studentFilter) {
        studentFilter.innerHTML =
            '<option value="">Bütün şagirdlər</option>' +
            [...students.entries()].map(([id, name]) => `
                <option value="${escapeHTML(id)}">${escapeHTML(name)}</option>
            `).join("");
        studentFilter.value = selectedStudent;
    }

    if (testFilter) {
        testFilter.innerHTML =
            '<option value="">Bütün testlər</option>' +
            [...tests.entries()].map(([id, title]) => `
                <option value="${escapeHTML(id)}">${escapeHTML(title)}</option>
            `).join("");
        testFilter.value = selectedTest;
    }

    const visibleResults = allResults.filter(result =>
        (!studentFilter?.value ||
            String(result.student_id) === studentFilter.value) &&
        (!testFilter?.value ||
            String(result.test_id) === testFilter.value)
    );

    if (!visibleResults.length) {
        c.innerHTML =
            allResults.length
                ? '<p class="empty-state">Bu seçimlərə uyğun nəticə yoxdur.</p>'
                : '<p class="empty-state">Son 30 gündə nəticə yoxdur.</p>';
        return;
    }

    c.innerHTML = visibleResults.map(r => `
        <div class="item-card" data-result-card="${escapeHTML(r.id)}">
            <h3>📊 ${escapeHTML(r.student_name || "Şagird")}</h3>

            <p>Test: ${escapeHTML(r.test_title || "Test")}</p>

            <p>
                Nəticə:
                <span class="result-score">${Number(r.score || 0)} / ${Number(r.total || 0)}</span>
            </p>

            ${renderOpenAnswerScore(r)}

            ${resultReviewControl(r.id)}

            <p>
                Qayda pozuntusu:
                ${Number(r.violation_count || 0)}

                ${
                    r.is_flagged
                        ? " — <strong style='color:#dc2626'>Şübhəli / avtomatik göndərilib</strong>"
                        : ""
                }
            </p>

            <p>
                Vaxt:
                ${
                    r.created_at
                        ? escapeHTML(
                            new Date(r.created_at).toLocaleString("az-AZ")
                        )
                        : "—"
                }
            </p>
        </div>
    `).join("");

    installResultReviewButtons(c);
}

function installResultReviewButtons(container) {
    container.querySelectorAll("[data-review-result]").forEach(button => {
        button.addEventListener("click", () => {
            loadResultReview(button.dataset.reviewResult, button);
        });
    });
}

function resultReviewControl(resultId) {
    return `
        <button
            type="button"
            class="secondary-btn"
            data-review-result="${escapeHTML(resultId)}"
        >
            Testin sual və cavablarına bax
        </button>
        <div
            class="result-review"
            role="dialog"
            aria-modal="true"
            aria-label="Test nəticəsinə baxış"
            hidden
        ></div>
    `;
}

function renderOpenAnswerScore(result) {
    const grades = Array.isArray(result.answers)
        ? result.answers.filter(answer =>
            answer &&
            typeof answer === "object" &&
            (answer.type === "open" || typeof answer.response === "string") &&
            typeof answer.is_correct === "boolean"
        )
        : [];

    if (!grades.length) return "";

    const correct = grades.filter(answer => answer.is_correct).length;

    return `<p class="open-answer-summary">Açıq cavablar: ${correct} / ${grades.length}</p>`;
}

function resultReviewHeader(resultId, score, total) {
    const result = allResults.find(
        entry => String(entry.id) === String(resultId)
    );

    return `
        <header class="review-screen-header">
            <div class="review-screen-heading">
                <span class="section-label">TEST NƏTİCƏSİNƏ BAXIŞ</span>
                <h2>${escapeHTML(result?.test_title || "Test")}</h2>
                <p>${escapeHTML(result?.student_name || "Şagird")} · Testin bütün sualları və cavabları</p>
            </div>
            <div class="review-screen-actions">
                <div class="review-screen-score">
                    <strong data-review-score>${Number(score || 0)}</strong>
                    <span>/ <span data-review-total>${Number(total || 0)}</span> bal</span>
                </div>
                <button type="button" class="review-close-button" data-close-review>
                    <span aria-hidden="true">×</span>
                    Bağla
                </button>
            </div>
        </header>
    `;
}

function installResultReviewControls(container, button) {
    if (container.dataset.controlsInstalled === "true") return;

    container.addEventListener("click", event => {
        if (
            event.target === container ||
            event.target.closest("[data-close-review]")
        ) {
            closeResultReview(container, button);
        }
    });
    container.dataset.controlsInstalled = "true";
}

function showResultReview(container, button) {
    container.hidden = false;
    document.body.classList.add("result-review-open");
    button.textContent = "Baxışı bağla";
    container.querySelector("[data-close-review]")?.focus();
}

function closeResultReview(container, button) {
    if (!container || !button) return;

    container.hidden = true;
    document.body.classList.remove("result-review-open");
    button.textContent = "Testin sual və cavablarına bax";
    button.focus();
}

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;

    const container = document.querySelector(".result-review:not([hidden])");
    const button = container?.parentElement.querySelector(
        "[data-review-result]"
    );

    if (container && button) {
        closeResultReview(container, button);
    }
});

async function loadResultReview(resultId, button) {
    const container = button.parentElement.querySelector(
        ".result-review"
    );
    if (!container) return;

    if (container.dataset.loaded === "true") {
        if (container.hidden) {
            showResultReview(container, button);
        } else {
            closeResultReview(container, button);
        }
        return;
    }

    button.disabled = true;
    button.textContent = "Test cavabları yüklənir...";

    try {
        const data = await api(
            `/results/${encodeURIComponent(resultId)}/review`
        );
        const items = Array.isArray(data.items) ? data.items : [];
        const header = resultReviewHeader(
            resultId,
            data.score,
            data.total
        );

        if (!items.length) {
            container.innerHTML = `
                <div class="review-screen">
                    ${header}
                    <main class="review-screen-content">
                        <p class="empty-state">Bu nəticə üçün sual və cavab məlumatı tapılmadı.</p>
                    </main>
                </div>
            `;
        } else {
            const canEditResult = currentUser?.role === "teacher";
            const renderedPassages = new Set();
            const questionsMarkup = items.map(item => {
                const isOpen = item.type === "open";
                const hasChoiceAnswer = item.passage_id
                    ? typeof item.selected_answer === "string"
                    : Number.isInteger(item.selected_answer);
                const gradeClass = item.is_correct
                    ? "is-correct"
                    : "is-incorrect";
                const passageMarkup = item.passage_id &&
                    !renderedPassages.has(String(item.passage_id))
                    ? (() => {
                        renderedPassages.add(String(item.passage_id));
                        return `
                            <section class="review-passage">
                                <span class="section-label">MƏTN</span>
                                <h2>${escapeHTML(item.passage_title || "Mətn")}</h2>
                                ${item.passage_image_url ? `<img class="passage-image-preview" src="${escapeHTML(item.passage_image_url)}" alt="${escapeHTML(item.passage_title || "Mətn şəkli")}">` : ""}
                                <div class="passage-reading-content">${escapeHTML(item.passage_content || "Mətn mövcud deyil.").replace(/\n/g, "<br>")}</div>
                            </section>
                        `;
                    })()
                    : "";

                return `
                    ${passageMarkup}
                    <article
                        class="review-question-card"
                        data-answer-index="${Number(item.index)}"
                        data-review-type="${isOpen ? "open" : "choice"}"
                    >
                        <header class="review-question-header">
                            <span class="review-question-number">${item.passage_id ? "Mətn sualı" : `Sual ${Number(item.index) + 1}`}</span>
                            <span class="review-question-kind">${isOpen ? "Açıq sual" : "Seçimli sual"}</span>
                            ${item.passage_id ? `<span class="passage-question-points">${Number(item.points)} bal</span>` : ""}
                        </header>
                        <p class="review-question-text">${escapeHTML(item.question_text || "Sual mətni saxlanmayıb.")}</p>
                        ${
                            isOpen
                                ? `
                                    <div class="review-answer-grid">
                                        <section class="review-answer-panel student-answer">
                                            <span>Şagirdin cavabı</span>
                                            <p>${escapeHTML(item.response || "Boş cavab")}</p>
                                        </section>
                                        <section class="review-answer-panel expected-answer">
                                            <span>Etalon cavab</span>
                                            <p>${escapeHTML(item.expected_answer || "Etalon cavab qeyd edilməyib")}</p>
                                        </section>
                                    </div>
                                `
                                : `
                                    <div class="review-options">
                                        ${(Array.isArray(item.options) ? item.options : []).map((option, optionIndex) => {
                                            const selected = item.passage_id
                                                ? String(option) === String(item.selected_answer)
                                                : optionIndex === item.selected_answer;
                                            const answerKey = item.passage_id
                                                ? String(option) === String(item.correct_answer)
                                                : optionIndex === item.correct_answer;
                                            const optionClass = selected
                                                ? item.is_correct
                                                    ? "is-selected-correct"
                                                    : "is-selected-wrong"
                                                : answerKey
                                                    ? "is-answer-key"
                                                    : "";
                                            const selectedLabel = selected
                                                ? `${item.graded_by === "Müəllim" ? "Müəllim qiyməti" : "Şagirdin seçimi"} · ${item.is_correct ? "Düzdür" : "Səhvdir"}`
                                                : "";
                                            const answerLabel = answerKey
                                                ? selected && item.graded_by === "Müəllim" && !item.is_correct
                                                    ? "Cavab açarı"
                                                    : "Düzgün cavab"
                                                : "";

                                            return `
                                                <div class="review-option ${optionClass}" data-selected="${selected}">
                                                    <span class="review-option-letter">${String.fromCharCode(65 + optionIndex)}</span>
                                                    <span class="review-option-text">${escapeHTML(option)}</span>
                                                    <span class="review-option-labels">
                                                        ${selected ? `<span class="review-option-label ${item.is_correct ? "is-correct" : "is-incorrect"}" data-selected-label>${escapeHTML(selectedLabel)}</span>` : ""}
                                                        ${answerKey ? `<span class="review-option-label is-answer-key">${answerLabel}</span>` : ""}
                                                    </span>
                                                </div>
                                            `;
                                        }).join("")}
                                    </div>
                                `
                        }
                        ${
                            isOpen || hasChoiceAnswer
                                ? `
                                    <div class="review-grade-row">
                                        <p class="review-grade-status ${gradeClass}">
                                            <span>${escapeHTML(item.graded_by || "AI")}</span>
                                            <strong>${item.is_correct ? "Düzgün cavab" : "Səhv cavab"}</strong>
                                        </p>
                                        ${
                                            canEditResult
                                                ? `
                                                    <div class="review-grade-actions">
                                                        <button type="button" class="review-grade-button mark-correct" data-grade-answer="true">Düzdür</button>
                                                        <button type="button" class="review-grade-button mark-incorrect" data-grade-answer="false">Səhvdir</button>
                                                    </div>
                                                    <p class="review-feedback" role="status"></p>
                                                `
                                                : ""
                                        }
                                    </div>
                                `
                                : ""
                        }
                    </article>
                `;
            }).join("");

            container.innerHTML = `
                <div class="review-screen">
                    ${header}
                    <main class="review-screen-content">
                    ${questionsMarkup}
                    </main>
                </div>
            `;

            container.querySelectorAll("[data-grade-answer]").forEach(
                gradeButton => {
                    gradeButton.addEventListener("click", () => {
                        const item = gradeButton.closest(
                            ".review-question-card"
                        );
                        setResultAnswerGrade(
                            resultId,
                            Number(item.dataset.answerIndex),
                            gradeButton.dataset.gradeAnswer === "true",
                            item
                        );
                    });
                }
            );
        }

        container.dataset.loaded = "true";
        installResultReviewControls(container, button);
        showResultReview(container, button);
    } catch (error) {
        container.innerHTML = `
            <div class="review-screen">
                ${resultReviewHeader(resultId, 0, 0)}
                <main class="review-screen-content">
                    <p class="form-message error" role="alert">${escapeHTML(error.message)}</p>
                </main>
            </div>
        `;
        container.dataset.loaded = "error";
        installResultReviewControls(container, button);
        showResultReview(container, button);
    } finally {
        button.disabled = false;
        if (container.dataset.loaded !== "true" && container.hidden) {
            button.textContent = "Testin sual və cavablarına bax";
        }
    }
}

async function setResultAnswerGrade(resultId, index, isCorrect, item) {
    const buttons = [...item.querySelectorAll("[data-grade-answer]")];
    const status = item.querySelector(".review-grade-status");
    const feedback = item.querySelector(".review-feedback");

    buttons.forEach(button => { button.disabled = true; });
    feedback.textContent = "Yadda saxlanılır...";

    try {
        const data = await api(
            `/results/${encodeURIComponent(resultId)}/answer`,
            "PATCH",
            { index, is_correct: isCorrect }
        );
        const reviewContainer = item.closest(".result-review");
        const reviewScore = reviewContainer?.querySelector("[data-review-score]");
        const reviewTotal = reviewContainer?.querySelector("[data-review-total]");
        if (reviewScore) reviewScore.textContent = String(data.score);
        if (reviewTotal) reviewTotal.textContent = String(data.total);
        const result = allResults.find(
            entry => String(entry.id) === String(resultId)
        );

        if (result) {
            result.score = data.score;
            if (!Array.isArray(result.answers)) result.answers = [];
            result.answers[index] = data.answer;
        }
// Müəllim qiyməti dəyişdikdən sonra leaderboard-u yenilə.
await loadLeaderboard();
        const reviewer = data.answer.graded_by || "Müəllim";
        if (status) {
            status.classList.toggle("is-correct", isCorrect);
            status.classList.toggle("is-incorrect", !isCorrect);
            status.innerHTML = `<span>${escapeHTML(reviewer)}</span><strong>${isCorrect ? "Düzgün cavab" : "Səhv cavab"}</strong>`;
        }
        if (feedback) {
            feedback.textContent = `Qiymət yadda saxlanıldı. Yeni nəticə: ${data.score}/${data.total}.`;
        }
        if (item.dataset.reviewType === "choice") {
            const selectedOption = item.querySelector(
                '.review-option[data-selected="true"]'
            );
            const selectedLabel = selectedOption?.querySelector(
                "[data-selected-label]"
            );
            selectedOption?.classList.toggle("is-selected-correct", isCorrect);
            selectedOption?.classList.toggle("is-selected-wrong", !isCorrect);
            if (selectedLabel) {
                selectedLabel.classList.toggle("is-correct", isCorrect);
                selectedLabel.classList.toggle("is-incorrect", !isCorrect);
                selectedLabel.textContent =
                    `${reviewer} qiyməti · ${isCorrect ? "Düzdür" : "Səhvdir"}`;
            }
        }
        const resultCard = [...document.querySelectorAll("[data-result-card]")]
            .find(card => card.dataset.resultCard === String(resultId));
        const scoreLabel = resultCard?.querySelector(".result-score");
        if (scoreLabel) {
            scoreLabel.textContent = `${data.score} / ${data.total}`;
        }
        const summary = resultCard?.querySelector(".open-answer-summary");
        if (summary && result) {
            const grades = result.answers.filter(answer =>
                answer &&
                typeof answer === "object" &&
                (answer.type === "open" || typeof answer.response === "string") &&
                typeof answer.is_correct === "boolean"
            );
            const correct = grades.filter(answer => answer.is_correct).length;
            summary.textContent = `Açıq cavablar: ${correct} / ${grades.length}`;
        }
    } catch (error) {
        feedback.textContent = error.message;
    } finally {
        buttons.forEach(button => { button.disabled = false; });
    }
}

function renderStudentResults() {
    const c = $("studentResultsList");

    if (!c) return;

    if (!allResults.length) {
        c.innerHTML =
            '<p class="empty-state">Hələ tamamlanmış test nəticən yoxdur.</p>';
        return;
    }

    c.innerHTML = allResults.map(r => {
        const score = Number(r.score || 0);
        const total = Number(r.total || 0);
        const percentage = total > 0
            ? Math.round((score / total) * 100)
            : 0;

        return `
            <div class="item-card">
                <h3>📊 ${escapeHTML(r.test_title || "Test")}</h3>
                <p>Nəticə: ${score} / ${total} (${percentage}%)</p>
                ${renderOpenAnswerScore(r)}
                ${resultReviewControl(r.id)}
                <p>Qayda pozuntusu: ${Number(r.violation_count || 0)}</p>
                <p>
                    Tarix:
                    ${
                        r.created_at
                            ? escapeHTML(
                                new Date(r.created_at).toLocaleString("az-AZ")
                            )
                            : "—"
                    }
                </p>
            </div>
        `;
    }).join("");

    installResultReviewButtons(c);
}

/* =========================
   ŞAGİRD TESTLƏRİ
========================= */

function renderStudentTests() {
    const c = $("studentTestsList");

    if (!c || currentTest) return;

    const completedTestIds = new Set(
        allResults.map(result => String(result.test_id))
    );
    const available = allTests.filter(t =>
        t.status === "published" &&
        !isTestExpired(t) &&
        !completedTestIds.has(String(t.id))
    );

    if (!available.length) {
        c.innerHTML =
            '<p class="empty-state">Hazırda sənə təyin edilmiş aktiv test yoxdur.</p>';
        return;
    }

    c.innerHTML = available.map(t => `
        <div class="item-card">
            <h3>📝 ${escapeHTML(t.title)}</h3>

            <p>Sual sayı: ${Number(t.question_count || 0)}</p>

            <p>
                Vaxt:
                ${
                    t.duration_minutes
                        ? Number(t.duration_minutes) + " dəqiqə"
                        : "Limitsiz"
                }
            </p>

            <p>
                Son tarix:
                ${
                    t.expires_at
                        ? escapeHTML(
                            new Date(t.expires_at).toLocaleString("az-AZ")
                        )
                        : "—"
                }
            </p>

            <button
                class="primary-btn"
                onclick="startTest('${escapeHTML(t.id)}')"
            >
                Testə başla
            </button>
        </div>
    `).join("");
}

/* =========================
   TESTƏ BAŞLA
========================= */

async function startTest(id) {
    if (currentTest || testSubmitting) return;

    try {
        const data = await api(
            `/tests/${encodeURIComponent(id)}/start`,
            "POST",
            {}
        );

        if (!data.test || !Array.isArray(data.test.questions)) {
            throw new Error("Test sualları tapılmadı.");
        }

        currentTest = data.test;

        violationCount = Number(
            data.attempt?.violation_count || 0
        );

        testSubmitting = false;
        violationBusy = false;
        lastViolationTime = 0;

        showTestScreen(data.attempt || {});

    } catch (error) {
        currentTest = null;
        alert(error.message);
    }
}

/* =========================
   TEST EKRANI
========================= */

function showTestScreen(attempt = {}) {
    const section = $("studentTestsList");

    if (!section || !currentTest) return;

    const questions = currentTest.questions;

    section.innerHTML = `
        <div class="item-card test-taking">
            <h2>${escapeHTML(currentTest.title)}</h2>

            <div class="test-status-bar">
                <strong id="testTimer">
                    ${
                        currentTest.duration_minutes
                            ? "Vaxt hesablanır..."
                            : "Vaxt limiti yoxdur"
                    }
                </strong>

                <span id="violationStatus">
                    Qayda pozuntusu: ${violationCount}/2
                </span>
            </div>

            <form id="studentAnswerForm">

                ${Array.isArray(currentTest.passages) ? currentTest.passages.map((passage, passageIndex) => `
                    <section class="passage-reading-card">
                        <h2>${passageIndex + 1}. ${escapeHTML(passage.title)}</h2>
                        ${passage.image_url ? `<img class="passage-image-preview" src="${escapeHTML(passage.image_url)}" alt="${escapeHTML(passage.title)}">` : ""}
                        <div class="passage-reading-content">${escapeHTML(passage.content).replace(/\n/g, "<br>")}</div>
                        <div class="passage-reading-questions">
                            ${(passage.questions || []).map((q, qIndex) => `
                                <div class="question-card">
                                    <h3>${qIndex + 1}. ${escapeHTML(q.question_text)}</h3>
                                    <small class="passage-question-points">${Number(q.points)} bal</small>
                                    ${q.question_type === "open"
                                        ? `<label class="open-answer-field">Cavabın
                                            <textarea class="open-answer-input" data-passage-answer="${escapeHTML(passage.id)}:${escapeHTML(q.id)}" maxlength="4000" rows="5" required></textarea>
                                          </label>`
                                        : (q.options || []).map((option, optionIndex) => `
                                            <label class="answer-option">
                                                <input type="radio" name="passage-answer-${passage.id}-${q.id}" value="${escapeHTML(option)}" required>
                                                ${escapeHTML(option)}
                                            </label>`).join("")}
                                </div>`).join("")}
                        </div>
                    </section>
                `).join("") : ""}

                ${questions.map((q, i) => `
                    <div class="question-card">
                        <h3>
                            ${i + 1}.
                            ${escapeHTML(q.question_text || q.text)}
                        </h3>

                        ${
                            q.type === "open"
                                ? `
                                    <label class="open-answer-field">
                                        Cavabın
                                        <textarea
                                            class="open-answer-input"
                                            name="answer-${i}"
                                            maxlength="4000"
                                            rows="5"
                                            placeholder="Cavabını burada yaz..."
                                            required
                                        ></textarea>
                                    </label>
                                `
                                : (q.options || []).map((o, j) => `
                                    <label class="answer-option">
                                        <input
                                            type="radio"
                                            name="answer-${i}"
                                            value="${j}"
                                        >

                                        ${escapeHTML(o)}
                                    </label>
                                `).join("")
                        }
                    </div>
                `).join("")}

                <button
                    class="primary-btn full-btn"
                    id="submitTestButton"
                    type="submit"
                >
                    Testi göndər
                </button>
            </form>
        </div>
    `;

    $("studentAnswerForm")?.addEventListener(
        "submit",
        submitTest
    );

    try {
        prepareTestTimer(attempt);
    } catch (error) {
        console.error("Test taymeri başladılmadı:", error);
        const timer = $("testTimer");
        if (timer) {
            timer.textContent = "Taymer xətası: vaxt serverdə yoxlanılır";
        }
        stopTestTimer();
    }

    installExitDetection();
}

function prepareTestTimer(attempt = {}) {
    if (Number(currentTest.duration_minutes) > 0) {
        if (!attempt.started_at) {
            throw new Error("Testin başlanma vaxtı serverdən alınmadı.");
        }

        const started = new Date(attempt.started_at).getTime();

        if (!Number.isFinite(started)) {
            throw new Error("Testin başlanma vaxtı düzgün deyil.");
        }

        testDeadline =
            started +
            Number(currentTest.duration_minutes) * 60000;

        startTestTimer();

    } else {
        stopTestTimer();
    }
}

/* =========================
   TAYMER
========================= */

function stopTestTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
    }

    timerInterval = null;
    testDeadline = null;
}

function startTestTimer() {
    if (!testDeadline) return;

    if (timerInterval) {
        clearInterval(timerInterval);
    }

    const tick = () => {
        if (!currentTest || testSubmitting) {
            stopTestTimer();
            return;
        }

        const remaining = Math.max(
            0,
            testDeadline - Date.now()
        );

        const el = $("testTimer");

        if (el) {
            // 1 saatdan çox qalıbsa saat formatı (H:MM:SS), yoxsa MM:SS
            let display;

            if (remaining >= 3600000) {
                const hours = Math.floor(remaining / 3600000);
                const minutes = String(
                    Math.floor((remaining % 3600000) / 60000)
                ).padStart(2, "0");
                const seconds = String(
                    Math.floor((remaining % 60000) / 1000)
                ).padStart(2, "0");

                display = `Qalan vaxt: ${hours}:${minutes}:${seconds}`;
            } else {
                const minutes = String(
                    Math.floor(remaining / 60000)
                ).padStart(2, "0");
                const seconds = String(
                    Math.floor((remaining % 60000) / 1000)
                ).padStart(2, "0");

                display = `Qalan vaxt: ${minutes}:${seconds}`;
            }

            el.textContent = display;
        }

        if (remaining <= 0) {
            if (timerInterval) {
                clearInterval(timerInterval);
            }
            timerInterval = null;
            forceSubmit("time_expired");
            return;
        }
    };

    tick();

    if (testDeadline && !testSubmitting) {
        timerInterval = setInterval(tick, 1000);
    }
}

/* =========================
   TEST QAYDA POZUNTUSU NƏZARƏTİ
========================= */

function installExitDetection() {
    removeExitDetection();

    document.addEventListener(
        "visibilitychange",
        onVisibilityChange
    );
    document.addEventListener("contextmenu", onExamContextMenu, true);
    document.addEventListener("selectstart", onExamSelectStart, true);
    document.addEventListener("dragstart", onExamDragStart, true);
    document.addEventListener("copy", onExamClipboard, true);
    document.addEventListener("cut", onExamClipboard, true);
    document.addEventListener("paste", onExamClipboard, true);
    document.addEventListener("keydown", onExamKeyDown, true);
}

function removeExitDetection() {
    document.removeEventListener(
        "visibilitychange",
        onVisibilityChange
    );
    document.removeEventListener("contextmenu", onExamContextMenu, true);
    document.removeEventListener("selectstart", onExamSelectStart, true);
    document.removeEventListener("dragstart", onExamDragStart, true);
    document.removeEventListener("copy", onExamClipboard, true);
    document.removeEventListener("cut", onExamClipboard, true);
    document.removeEventListener("paste", onExamClipboard, true);
    document.removeEventListener("keydown", onExamKeyDown, true);
}

function onVisibilityChange() {
    if (!currentTest || testSubmitting) return;

    if (document.hidden) {
        registerViolation("tab_switch");
    }
}

function hasActiveTest() {
    return Boolean(currentTest) && !testSubmitting;
}

function isExamInteraction(event) {
    return (
        hasActiveTest() &&
        event.target instanceof Element &&
        event.target.closest(".test-taking")
    );
}

function isOpenAnswerField(target) {
    return (
        target instanceof Element &&
        target.closest(".open-answer-input")
    );
}

function onExamContextMenu(event) {
    if (!isExamInteraction(event) || isOpenAnswerField(event.target)) {
        return;
    }

    event.preventDefault();
}

function onExamSelectStart(event) {
    if (!isExamInteraction(event) || isOpenAnswerField(event.target)) {
        return;
    }

    event.preventDefault();
}

function onExamDragStart(event) {
    if (!isExamInteraction(event)) return;

    event.preventDefault();
    registerViolation("drag_attempt");
}

function onExamClipboard(event) {
    if (!hasActiveTest()) return;

    if (
        event.type !== "paste" &&
        isOpenAnswerField(event.target)
    ) {
        return;
    }

    event.preventDefault();
    registerViolation(`${event.type}_attempt`);
}

function onExamKeyDown(event) {
    if (!hasActiveTest()) return;

    const key = event.key.toLowerCase();
    const modifier = event.ctrlKey || event.metaKey;
    const answerField = isOpenAnswerField(event.target);
    const pasteShortcut =
        (modifier && key === "v") ||
        (event.shiftKey && key === "insert");
    const copyShortcut =
        (modifier && ["c", "x"].includes(key) && !answerField) ||
        (event.ctrlKey && key === "insert");
    const restrictedShortcut =
        event.key === "F12" ||
        (modifier && ["f", "p", "s", "u"].includes(key)) ||
        (modifier && event.shiftKey && ["i", "j", "c"].includes(key)) ||
        (event.altKey && event.metaKey && ["i", "j", "c"].includes(key));

    if (!pasteShortcut && !copyShortcut && !restrictedShortcut) {
        return;
    }

    event.preventDefault();
    registerViolation(
        pasteShortcut
            ? "paste_shortcut"
            : copyShortcut
                ? "copy_shortcut"
                : "restricted_shortcut"
    );
}

/* =========================
   POZUNTU QEYDİ
========================= */

async function registerViolation(reason) {
    if (!currentTest || testSubmitting || violationBusy) {
        return;
    }

    // Eyni hadisənin qısa müddətdə təkrar qeydə alınmasının qarşısı.
    const now = Date.now();

    if (now - lastViolationTime < 1500) {
        return;
    }

    lastViolationTime = now;
    violationBusy = true;

    try {
        const data = await api(
            `/tests/${encodeURIComponent(currentTest.id)}/violation`,
            "POST",
            { reason }
        );

        violationCount = Number(
            data.violation_count ?? violationCount + 1
        );

        const label = $("violationStatus");

        if (label) {
            label.textContent =
                `Qayda pozuntusu: ${violationCount}/2`;
        }

        if (violationCount === 1) {
            alert(
                "Diqqət! Test zamanı mətn seçmə/köçürmə və ya başqa səhifəyə " +
                "keçmə cəhdi qeydə alındı. " +
                "İkinci pozuntuda test avtomatik göndəriləcək."
            );
        }

        if (violationCount >= 2) {
            await forceSubmit("second_violation");
        }

    } catch (error) {
        console.warn(
            "Pozuntu qeydə alınmadı:",
            error.message
        );

        // Server xətası olduqda istifadəçi yenidən cəhd edə bilsin.
        lastViolationTime = 0;

    } finally {
        violationBusy = false;
    }
}

/* =========================
   CAVABLARI TOPLA
========================= */

function collectAnswers() {
    if (!currentTest || !Array.isArray(currentTest.questions)) {
        return [];
    }

    return currentTest.questions.map((q, i) => {
        if (q.type === "open") {
            const input = document.querySelector(
                `textarea[name="answer-${i}"]`
            );
            return input?.value.trim() || null;
        }

        const selected = document.querySelector(
            `input[name="answer-${i}"]:checked`
        );

        return selected ? Number(selected.value) : null;
    });
}

function collectPassageAnswers() {
    const result = {};
    document.querySelectorAll("[data-passage-answer]").forEach(input => {
        result[input.dataset.passageAnswer] = input.value.trim();
    });
    document.querySelectorAll(
        'input[name^="passage-answer-"]:checked'
    ).forEach(input => {
        const passage = currentTest.passages.find(item =>
            input.name.includes(item.id)
        );
        if (!passage) return;
        const question = passage.questions.find(item =>
            input.name.endsWith(item.id)
        );
        if (question) result[`${passage.id}:${question.id}`] = input.value;
    });
    return result;
}

/* =========================
   AVTOMATİK GÖNDƏRİLMƏ
========================= */

async function forceSubmit(reason) {
    if (!currentTest || testSubmitting) return;

    const answers = collectAnswers();
    const passageAnswers = collectPassageAnswers();

    await sendTest(answers, passageAnswers, true, reason);
}

/* =========================
   ƏLLƏ GÖNDƏRİLMƏ
========================= */

async function submitTest(event) {
    event.preventDefault();

    if (!currentTest || testSubmitting) return;

    const answers = collectAnswers();
    const passageAnswers = collectPassageAnswers();

    if (testDeadline && Date.now() >= testDeadline) {
        const passageAnswers = collectPassageAnswers();
        return sendTest(answers, passageAnswers, true, "time_expired");
    }

    if (answers.some(a => a === null)) {
        return alert("Bütün sualları cavablandır!");
    }

    if (
        Array.isArray(currentTest.passages) &&
        currentTest.passages.some(passage =>
            (passage.questions || []).some(question =>
                !passageAnswers[`${passage.id}:${question.id}`]?.trim()
            )
        )
    ) {
        return alert("Bütün mətn üzrə sualları cavablandır!");
    }

    if (!confirm(
        "Cavabları göndərmək istəyirsən? Göndərdikdən sonra yenidən cəhd edə bilməyəcəksən."
    )) {
        return;
    }

    await sendTest(answers, passageAnswers, false, "manual");
}

/* =========================
   TEST GÖNDƏR
========================= */

async function sendTest(answers, passageAnswers, forced, reason) {
    if (!currentTest || testSubmitting) return;

    const deadline = testDeadline;
    testSubmitting = true;

    stopTestTimer();
    removeExitDetection();

    const button = $("submitTestButton");

    if (button) {
        button.disabled = true;
        button.textContent = "Göndərilir...";
    }

    try {
        const result = await api(
            `/tests/${encodeURIComponent(currentTest.id)}/submit`,
            "POST",
            {
                answers,
                passageAnswers,
                forced,
                reason
            }
        );

        alert(
            forced
                ? `Test avtomatik göndərildi. Nəticə: ${result.score}/${result.total}`
                : `Test tamamlandı! Nəticən: ${result.score}/${result.total}`
        );

        currentTest = null;
        testSubmitting = false;
        violationBusy = false;
        violationCount = 0;

        await refreshData();

        showSection("studentTests");

    } catch (error) {
        testSubmitting = false;

        if (button) {
            button.disabled = false;
            button.textContent = "Testi göndər";
        }

        // Test hələ aktivdirsə, nəzarəti yenidən qur.
        if (currentTest) {
            installExitDetection();

            if (deadline) {
                testDeadline = deadline;
            }

            if (deadline && deadline > Date.now()) {
                startTestTimer();
            }
        }

        alert(
            "Test göndərilmədi: " + error.message +
            "\nİnternet bağlantısını yoxla və yenidən cəhd et."
        );
    }
}

/* =========================
   AI SUAL YARATMA
========================= */

async function generateAIQuestions() {
    const topic = $("aiTopic")?.value.trim();

    const count = Number(
        $("aiQuestionCount")?.value
    );

    const difficulty = $("aiDifficulty")?.value;
    const questionType = $("aiQuestionType")?.value || "mixed";
    const grade = Number($("testGrade")?.value);

    if (!topic) {
        return message(
            "aiMessage",
            "Əvvəlcə mövzunu yaz.",
            true
        );
    }

    if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > 30
    ) {
        return message(
            "aiMessage",
            "Sual sayı 1-30 arasında olmalıdır.",
            true
        );
    }

    const button = $("aiGenerateButton");

    if (button) {
        button.disabled = true;
        button.textContent = "AI suallar hazırlayır...";
    }

    try {
        const data = await api(
            "/ai/generate",
            "POST",
            {
                topic,
                count,
                difficulty,
                questionType,
                grade
            }
        );

        if (!Array.isArray(data.questions) || !data.questions.length) {
            throw new Error("AI sual qaytarmadı.");
        }

        data.questions.forEach(addQuestion);

        message(
            "aiMessage",
            `${data.questions.length} sual əlavə edildi.`
        );

    } catch (error) {
        message(
            "aiMessage",
            error.message,
            true
        );

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "✨ Mövzudan sual yarat";
        }
    }
}

/* =========================
   PDF-DƏN SUAL KÖÇÜRMƏ
========================= */

async function importPDFQuestions() {
    const file = $("pdfFile")?.files?.[0];

    if (!file) {
        return message(
            "aiMessage",
            "Əvvəlcə PDF faylı seç.",
            true
        );
    }

    if (
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")
    ) {
        return message(
            "aiMessage",
            "Yalnız PDF faylı yükləyə bilərsən.",
            true
        );
    }

    if (file.size > 50 * 1024 * 1024) {
        return message(
            "aiMessage",
            "PDF maksimum 50 MB ola bilər.",
            true
        );
    }

    const button = $("pdfImportButton");

    if (button) {
        button.disabled = true;
        button.textContent = "PDF-dən hazır suallar köçürülür...";
    }

    message(
        "aiMessage",
        "PDF-dəki mövcud suallar və cavablar axtarılır. Böyük faylda bu bir neçə dəqiqə çəkə bilər."
    );

    try {
        const fd = new FormData();

        fd.append("file", file);
        fd.append("mode", "copy");

        let response;

        try {
            response = await fetch("/api/ai/pdf", {
                method: "POST",
                credentials: "same-origin",
                body: fd,
                signal: AbortSignal.timeout(280000)
            });
        } catch (error) {
            if (error.name === "TimeoutError") {
                throw new Error(
                    "PDF emalı vaxtında tamamlanmadı. Daha kiçik PDF faylı ilə yenidən yoxla."
                );
            }

            throw new Error(
                "Serverə qoşulmaq mümkün olmadı."
            );
        }

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(
                data.message ||
                data.error ||
                `PDF xətası: ${response.status}`
            );
        }

        if (
            !Array.isArray(data.questions) ||
            !data.questions.length
        ) {
            throw new Error("PDF-də sual tapılmadı.");
        }

        data.questions.forEach(addQuestion);

        const reviewCount = data.questions.filter(
            question => question.answerNeedsReview
        ).length;
        const summary = `${data.questions.length} hazır sual PDF-dən köçürüldü.`;

        message(
            "aiMessage",
            `${summary} Açıq sualların etalon cavablarını yoxla.${reviewCount ? ` AI ${reviewCount} sualın cavabına əmin olmadı; cavabı redaktorda dəqiqləşdir.` : ""}`
        );

    } catch (error) {
        message(
            "aiMessage",
            error.message,
            true
        );

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "📄 PDF-dən hazır sualları köçür";
        }
    }
}

/* =========================
   DÜYMƏLƏR
========================= */

$("aiGenerateButton")?.addEventListener(
    "click",
    generateAIQuestions
);

$("pdfImportButton")?.addEventListener(
    "click",
    importPDFQuestions
);

$("passageAiGenerateButton")?.addEventListener(
    "click",
    generatePassageWithAI
);

/* =========================
   SESSİYANIN YOXLANMASI
========================= */

async function checkSession() {
    try {
        const data = await api("/me");

        if (data.user) {
            currentUser = data.user;
            await openDashboard();
        }

    } catch (error) {
        console.log("Aktiv sessiya yoxdur.");
    }
}

/* =========================
   SƏHİFƏ AÇILDIQDA
========================= */

document.addEventListener("DOMContentLoaded", () => {
    showLogin("teacher");
    checkSession();
});
