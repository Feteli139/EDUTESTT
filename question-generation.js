function parseGradeFromTopic(topic, selectedGrade) {
    const text = String(topic || "").toLocaleLowerCase("az");
    const gradeMatch = text.match(
        /(?:^|\D)(1[01]|[0-9])\s*(?:-\s*)?(?:ci|cı|cu|cü)?\s*sinif(?:i|in)?(?:\D|$)/u
    ) || text.match(
        /sinif(?:i|in)?\s*(1[01]|[0-9])(?:\D|$)/u
    );

    return gradeMatch
        ? Number(gradeMatch[1])
        : Number(selectedGrade);
}

function hasMissingSourceContext(questionText) {
    const text = String(questionText || "");
    const refersToSource =
        /(?:^|[^\p{L}\p{N}])(?:şeirdə|şeirə görə|mətndə|mətnə görə|hekayədə|hekayəyə görə|əsərdə|əsərə görə|yuxarıdakı mətndə)(?=$|[^\p{L}\p{N}])/iu
            .test(text);
    const includesPassage =
        /(?:«[^»]{30,}»|“[^”]{30,}”|"[^"]{30,}")/su.test(text);

    return refersToSource && !includesPassage;
}

module.exports = {
    parseGradeFromTopic,
    hasMissingSourceContext
};
