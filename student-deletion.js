async function deleteStudentRecords(supabase, db, studentId) {
    const tables = [
        "edutest_app_results",
        "edutest_app_leaderboard_scores",
        "edutest_app_attempts"
    ];

    for (const table of tables) {
        await db(
            supabase.from(table)
                .delete()
                .eq("student_id", studentId)
        );
    }
}

module.exports = { deleteStudentRecords };
