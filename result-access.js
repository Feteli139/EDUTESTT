function resultReviewOwnerFilter(role, userId) {
    if (!userId) return null;

    if (role === "student") {
        return { column: "student_id", value: userId };
    }

    if (role === "teacher") {
        return { column: "teacher_id_snapshot", value: userId };
    }

    return null;
}

module.exports = { resultReviewOwnerFilter };
