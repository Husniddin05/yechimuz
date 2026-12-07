import {
  IAIService,
  ProblemAnalysisInput,
  GeneratedChallengeOutput,
  SolverMatchResult,
  SolutionEvaluationInput,
  SolutionEvaluationOutput,
} from "./ai.interface";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_TIMEOUT_MS = 15000;

const VALID_VERDICTS = ["EXCELLENT", "RECOMMENDED", "NEEDS_REVISION", "HIGH_RISK"] as const;

function clampScore(value: unknown, fallback = 50): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(100, Math.max(0, num)));
}

function toStringArray(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

export class GeminiAIProvider implements IAIService {
  private getApiKey(): string | undefined {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key || key === "your_gemini_api_key_here" || key === "your_google_gemini_api_key_here") {
      return undefined;
    }
    return key;
  }

  private getModel(): string {
    return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  }

  private async callGeminiJson<T>(prompt: string): Promise<T | null> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      return null;
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${this.getModel()}:generateContent`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.3,
          },
        }),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      });

      if (!response.ok) {
        console.warn(`Gemini API HTTP ${response.status}; falling back to local AI engine.`);
        return null;
      }

      const json = await response.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof rawText !== "string" || !rawText.trim()) {
        return null;
      }

      const cleanJson = rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
      return JSON.parse(cleanJson) as T;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.warn(`Gemini API call failed (${message}); falling back to local AI engine.`);
      return null;
    }
  }

  async generateChallenge(input: ProblemAnalysisInput): Promise<GeneratedChallengeOutput> {
    const prompt = `Siz YechimUZ platformasining senior AI Challenge Architectisiz. Quyidagi muammoni tahlil qilib FAQAT JSON formatida javob bering (o'zbek tilida).
Muammo nomi: "${input.title}"
Muammo tavsifi: "${input.rawDescription}"
Hudud: "${input.region || "Farg'ona"}"

JSON formati strictly:
{
  "structuredTitle": "...",
  "formattedObjective": "...",
  "categorySlug": "agriculture-water | ecology-waste | industry-engineering | it-ai | energy-greentech | education-social",
  "suggestedSkills": ["Skill1", "Skill2"],
  "targetKPIs": [{"name": "...", "target": "..."}],
  "challengeFormat": "INNOVATION | AGRO_TECH | ECO_SOLUTIONS | SOFTWARE",
  "missingFields": [],
  "generatedQuestions": ["Q1", "Q2"]
}`;

    const parsed = await this.callGeminiJson<Partial<GeneratedChallengeOutput>>(prompt);
    if (parsed && typeof parsed.structuredTitle === "string" && typeof parsed.formattedObjective === "string") {
      const fallback = this.fallbackUzbekNLP(input);
      const validKPIs = Array.isArray(parsed.targetKPIs)
        ? parsed.targetKPIs.filter(
            (k): k is { name: string; target: string } =>
              Boolean(k && typeof k.name === "string" && typeof k.target === "string")
          )
        : [];

      return {
        structuredTitle: parsed.structuredTitle.trim() || fallback.structuredTitle,
        formattedObjective: parsed.formattedObjective.trim() || fallback.formattedObjective,
        categorySlug: typeof parsed.categorySlug === "string" && parsed.categorySlug.trim()
          ? parsed.categorySlug.trim()
          : fallback.categorySlug,
        suggestedSkills: toStringArray(parsed.suggestedSkills, fallback.suggestedSkills),
        targetKPIs: validKPIs.length > 0 ? validKPIs : fallback.targetKPIs,
        challengeFormat: typeof parsed.challengeFormat === "string" && parsed.challengeFormat.trim()
          ? parsed.challengeFormat.trim()
          : fallback.challengeFormat,
        missingFields: toStringArray(parsed.missingFields, []),
        generatedQuestions: toStringArray(parsed.generatedQuestions, fallback.generatedQuestions),
      };
    }

    return this.fallbackUzbekNLP(input);
  }

  private fallbackUzbekNLP(input: ProblemAnalysisInput): GeneratedChallengeOutput {
    const text = (input.title + " " + input.rawDescription).toLowerCase();

    let categorySlug = "agriculture-water";
    let skills = ["IoT", "Agriculture", "Automation"];
    let challengeFormat = "AGRO_TECH";

    if (text.includes("plastik") || text.includes("chiqindi") || text.includes("ekologiya")) {
      categorySlug = "ecology-waste";
      skills = ["Ecology", "Logistics", "Waste Recycling", "Process Automation"];
      challengeFormat = "ECO_SOLUTIONS";
    } else if (text.includes("ai") || text.includes("dastur") || text.includes("python") || text.includes("model")) {
      categorySlug = "it-ai";
      skills = ["Python", "Computer Vision", "Machine Learning", "Mobile App"];
      challengeFormat = "SOFTWARE";
    } else if (text.includes("elektr") || text.includes("energiya") || text.includes("quyosh")) {
      categorySlug = "energy-greentech";
      skills = ["Solar Energy", "Embedded Systems", "Electrical Engineering"];
      challengeFormat = "GREEN_TECH";
    }

    return {
      structuredTitle: `${input.title} bo'yicha Rasmiy Challenge`,
      formattedObjective: `${input.region || "Farg'ona"} hududida muammoni avtomatlashtirish, samaradorlikni oshirish va resurslarni tejashga yo'naltirilgan texnologik yechim topshirig'i.`,
      categorySlug,
      suggestedSkills: skills,
      targetKPIs: [
        { name: "Samaradorlik ko'rsatkichi", target: "30-40% oshirish" },
        { name: "Amalga oshirish muddati", target: "45 kun" },
        { name: "ROI o'zini qoplash muddati", target: "6 oy" },
      ],
      challengeFormat,
      missingFields: ["Aniq apparat modeli", "Byudjet tasdiqlanishi"],
      generatedQuestions: [
        "Jarayon uchun zarur texnik infratuzilma allaqachon mavjudmi?",
        "Pilot sinovi o'tkaziladigan aniq joy va mas'ul shaxs tayinlanganmi?",
      ],
    };
  }

  async matchSolvers(
    challenge: {
      structuredTitle: string;
      suggestedSkills: string[];
      region: string;
      formattedObjective?: string;
      problemDescription?: string;
    },
    solvers: Array<{
      id: string;
      name: string;
      skills: string[];
      region: string;
      bio?: string;
      occupation?: string;
      experienceYears?: number;
      ratingAvg?: number;
      solvedCount?: number;
    }>
  ): Promise<SolverMatchResult[]> {
    if (solvers.length === 0) return [];

    const prompt = `Siz YechimUZ platformasining AI Matching Engine mutaxassisisiz.
Quyidagi Challenge va mutaxassislar (Solver) ro'yxatini tahlil qilib, har bir mutaxassisning muammoga mosligini 0 dan 100 gacha baholang va o'zbek tilida aniq sabablar keltiring.

CHALLENGE:
Sarlavha: "${challenge.structuredTitle}"
Maqsad: "${challenge.formattedObjective || ""}"
Muammo tavsifi: "${challenge.problemDescription || ""}"
Kerakli ko'nikmalar: ${challenge.suggestedSkills.join(", ")}
Hudud: "${challenge.region}"

MUTAXASSISLAR:
${JSON.stringify(
  solvers.map((s) => ({
    id: s.id,
    name: s.name,
    occupation: s.occupation || "Mutaxassis",
    experienceYears: s.experienceYears || 0,
    ratingAvg: s.ratingAvg ?? 5.0,
    solvedCount: s.solvedCount || 0,
    skills: s.skills,
    region: s.region,
    bio: s.bio || "",
  }))
)}

FAQAT quyidagi JSON formatida qaytaring:
{
  "matches": [
    {
      "solverId": "...",
      "matchScore": 88,
      "matchReasons": ["Sabab 1", "Sabab 2"]
    }
  ]
}`;

    const parsed = await this.callGeminiJson<{ matches?: Array<Partial<SolverMatchResult>> }>(prompt);
    const fallbackResults = this.fallbackMatchSolvers(challenge, solvers);

    if (parsed && Array.isArray(parsed.matches) && parsed.matches.length > 0) {
      const fallbackMap = new Map(fallbackResults.map((r) => [r.solverId, r]));
      const aiMap = new Map<string, SolverMatchResult>();

      for (const item of parsed.matches) {
        if (typeof item.solverId !== "string") continue;
        const base = fallbackMap.get(item.solverId);
        if (!base) continue;

        const reasons = toStringArray(item.matchReasons, base.matchReasons);
        aiMap.set(item.solverId, {
          solverId: base.solverId,
          solverName: base.solverName,
          matchScore: clampScore(item.matchScore, base.matchScore),
          matchReasons: reasons.length > 0 ? reasons : base.matchReasons,
        });
      }

      if (aiMap.size > 0) {
        const merged = solvers.map((s) => aiMap.get(s.id) || fallbackMap.get(s.id)!);
        return merged.sort((a, b) => b.matchScore - a.matchScore);
      }
    }

    return fallbackResults;
  }

  private fallbackMatchSolvers(
    challenge: {
      structuredTitle: string;
      suggestedSkills: string[];
      region: string;
      formattedObjective?: string;
      problemDescription?: string;
    },
    solvers: Array<{
      id: string;
      name: string;
      skills: string[];
      region: string;
      bio?: string;
      occupation?: string;
      experienceYears?: number;
      ratingAvg?: number;
      solvedCount?: number;
    }>
  ): SolverMatchResult[] {
    const results: SolverMatchResult[] = [];
    const challengeContext = `${challenge.structuredTitle} ${challenge.formattedObjective || ""} ${challenge.problemDescription || ""}`.toLowerCase();

    for (const solver of solvers) {
      let score = 40;
      const reasons: string[] = [];

      const matchingSkills = solver.skills.filter((skill) =>
        challenge.suggestedSkills.some((cs) => cs.toLowerCase() === skill.toLowerCase()) ||
        challengeContext.includes(skill.toLowerCase())
      );

      if (matchingSkills.length > 0) {
        score += Math.min(matchingSkills.length * 14, 32);
        reasons.push(`Ko'nikmalar mosligi: ${matchingSkills.join(", ")}`);
      }

      if ((solver.experienceYears || 0) >= 3) {
        score += 10;
        reasons.push(`Amaliy tajriba: ${solver.experienceYears} yil`);
      }

      if ((solver.solvedCount || 0) > 0) {
        score += Math.min((solver.solvedCount || 0) * 3, 10);
        reasons.push(`Muvaffaqiyatli yechilgan loyihalar: ${solver.solvedCount} ta`);
      }

      if ((solver.ratingAvg ?? 5.0) >= 4.5) {
        score += 5;
      }

      if (solver.region === challenge.region) {
        score += 10;
        reasons.push(`Hududiy moslik (${challenge.region} viloyati)`);
      } else {
        reasons.push("Masofaviy ish (Remote) imkoniyati");
      }

      results.push({
        solverId: solver.id,
        solverName: solver.name,
        matchScore: clampScore(score, 50),
        matchReasons: reasons,
      });
    }

    return results.sort((a, b) => b.matchScore - a.matchScore);
  }

  async evaluateSolution(input: SolutionEvaluationInput): Promise<SolutionEvaluationOutput> {
    const prompt = `Siz YechimUZ platformasining yetakchi Texnik Eksperti va Innovatsiyalar Auditorisiz.
Quyidagi muammo va unga yuborilgan yechim taklifini to'liq tekshirib chiqing, baholang va amaliy tavsiyalar bering. (Eslatma: yakuniy qarorni ekspert qabul qiladi.)

MUAMMO:
Sarlavha: "${input.problemTitle}"
Tavsif: "${input.problemDescription}"
Hudud: "${input.problemRegion || "Farg'ona"}"
Byudjet: ${input.problemBudget || 0} UZS
Kutilgan natija: "${input.problemTargetResult || "Noma'lum"}"

YECHIM TAKLIFI:
Sarlavha: "${input.solutionTitle}"
Tavsif: "${input.solutionDescription}"
Texnik yondashuv: "${input.technicalApproach}"
Kutilayotgan natija: "${input.expectedResult || ""}"
Taklif qilingan byudjet: ${input.estimatedCost} UZS
Muddati: ${input.estimatedDays} kun
Xatarlar tahlili: "${input.riskAnalysis || "Ko'rsatilmagan"}"
Yechim beruvchi mutaxassis: "${input.solverName || "Noma'lum"}" (${input.solverOccupation || ""})
Mutaxassis ko'nikmalari: ${(input.solverSkills || []).join(", ")}

Javobni FAQAT quyidagi JSON formatida qaytaring:
{
  "overallScore": 88,
  "feasibilityScore": 85,
  "innovationScore": 90,
  "costEfficiencyScore": 89,
  "verdict": "EXCELLENT" | "RECOMMENDED" | "NEEDS_REVISION" | "HIGH_RISK",
  "verdictText": "A'lo darajadagi yechim / Pilot loyihaga to'liq mos",
  "summary": "Yechim muammoning barcha asosiy parametrlariga mos tushadi...",
  "strengths": ["...", "..."],
  "weaknesses": ["...", "..."],
  "recommendations": ["...", "..."],
  "pilotReadiness": "Pilot sinoviga 90% tayyor...",
  "nextSteps": ["...", "..."]
}`;

    const parsed = await this.callGeminiJson<Partial<SolutionEvaluationOutput>>(prompt);
    if (parsed && typeof parsed.summary === "string" && parsed.summary.trim()) {
      const fallback = this.fallbackSolutionEvaluation(input);
      const verdict = VALID_VERDICTS.includes(parsed.verdict as any)
        ? (parsed.verdict as SolutionEvaluationOutput["verdict"])
        : fallback.verdict;

      return {
        overallScore: clampScore(parsed.overallScore, fallback.overallScore),
        feasibilityScore: clampScore(parsed.feasibilityScore, fallback.feasibilityScore),
        innovationScore: clampScore(parsed.innovationScore, fallback.innovationScore),
        costEfficiencyScore: clampScore(parsed.costEfficiencyScore, fallback.costEfficiencyScore),
        verdict,
        verdictText: typeof parsed.verdictText === "string" && parsed.verdictText.trim()
          ? parsed.verdictText.trim()
          : fallback.verdictText,
        summary: parsed.summary.trim(),
        strengths: toStringArray(parsed.strengths, fallback.strengths),
        weaknesses: toStringArray(parsed.weaknesses, fallback.weaknesses),
        recommendations: toStringArray(parsed.recommendations, fallback.recommendations),
        pilotReadiness: typeof parsed.pilotReadiness === "string" && parsed.pilotReadiness.trim()
          ? parsed.pilotReadiness.trim()
          : fallback.pilotReadiness,
        nextSteps: toStringArray(parsed.nextSteps, fallback.nextSteps),
      };
    }

    return this.fallbackSolutionEvaluation(input);
  }

  private fallbackSolutionEvaluation(input: SolutionEvaluationInput): SolutionEvaluationOutput {
    const techText = (input.technicalApproach + " " + input.solutionDescription).toLowerCase();

    let feasibilityScore = 70;
    const strengths: string[] = [];
    const weaknesses: string[] = [];
    const recommendations: string[] = [];
    const nextSteps: string[] = [];

    const techKeywords = [
      "iot", "datchik", "sensor", "avtomat", "klapan", "kontroller", "arduino", "raspberry",
      "python", "api", "baza", "mobil", "dastur", "sun'iy intellekt", "ai", "model", "server",
      "filtrlash", "qayta ishlash", "nasos", "energiya", "quyosh paneli", "akkumulyator"
    ];

    const matchedTech = techKeywords.filter((kw) => techText.includes(kw));
    if (matchedTech.length >= 3) {
      feasibilityScore += 20;
      strengths.push(`Zamonaviy va mos texnik vositalar tanlangan (${matchedTech.slice(0, 4).join(", ")})`);
    } else if (matchedTech.length >= 1) {
      feasibilityScore += 10;
      strengths.push("Amaliy apparat yoki dasturiy arxitektura rejalashtirilgan");
    } else {
      feasibilityScore -= 10;
      weaknesses.push("Texnik yondashuvda aniq texnologiyalar va apparat vositalari kam ko'rsatilgan");
    }

    if (input.riskAnalysis && input.riskAnalysis.length > 20) {
      feasibilityScore += 8;
      strengths.push("Ehtimoliy xatarlar va ularni bartaraf qilish choralari oldindan o'ylangan");
    } else {
      weaknesses.push("Xatarlar tahlili (Risk Analysis) yetarli darajada chuqur bayon qilinmagan");
      recommendations.push("Amaliyot jarayonidagi zaxira reja (Fallback plan) va ehtiyot qismlar ta'minotini aniqlashtiring");
    }

    let costScore = 80;
    if (input.problemBudget && input.problemBudget > 0) {
      const ratio = input.estimatedCost / input.problemBudget;
      if (ratio <= 0.85) {
        costScore = 95;
        strengths.push("Taklif qilingan byudjet muammo byudjetidan tejamkorroq va iqtisodiy jihatdan foydali");
      } else if (ratio <= 1.05) {
        costScore = 88;
        strengths.push("Byudjet muammo talablariga to'liq mos keladi");
      } else {
        costScore = 65;
        weaknesses.push("Taklif qilingan narx dastlabki belgilangan byudjetdan biroz yuqoriroq");
        recommendations.push("Loyiha bosqichma-bosqich moliyalashtirilsin yoki xarajatlar smetasi optimallashtirilsin");
      }
    } else {
      costScore = 85;
      strengths.push("O'rtacha bozor narxlariga mos keluvchi maqbul xarajatlar smetasi");
    }

    if (input.estimatedDays >= 14 && input.estimatedDays <= 90) {
      strengths.push(`Amalga oshirish muddati (${input.estimatedDays} kun) MVP va pilot sinovi uchun juda optimal`);
    } else if (input.estimatedDays < 14) {
      weaknesses.push(`Belgilangan muddat (${input.estimatedDays} kun) to'liq sinovdan o'tkazish uchun juda qisqa bo'lishi mumkin`);
      recommendations.push("Pilot sinov muddatini kamida 2-3 haftaga uzaytirib, yakuniy barqarorlikni tekshiring");
    } else {
      weaknesses.push(`Loyiha muddati (${input.estimatedDays} kun) uzoq muddatli`);
    }

    let innovationScore = 75;
    if (techText.includes("ai") || techText.includes("sun'iy intellekt") || techText.includes("iot") || techText.includes("avtomat")) {
      innovationScore = 90;
      strengths.push("Innovatsion intellektual va avtomatlashtirilgan mexanizmlar jalb qilingan");
    }

    if (input.solverSkills && input.solverSkills.length > 0) {
      strengths.push(`Yechimchining ko'nikmalari loyihaga mos: ${input.solverSkills.slice(0, 3).join(", ")}`);
    }

    feasibilityScore = Math.min(Math.max(feasibilityScore, 45), 98);
    innovationScore = Math.min(Math.max(innovationScore, 50), 98);
    costScore = Math.min(Math.max(costScore, 40), 98);

    const overallScore = Math.round((feasibilityScore * 0.45) + (costScore * 0.3) + (innovationScore * 0.25));

    let verdict: "EXCELLENT" | "RECOMMENDED" | "NEEDS_REVISION" | "HIGH_RISK" = "RECOMMENDED";
    let verdictText = "Tavsiya etiladi: Loyiha talablariga mos keladi";
    if (overallScore >= 85) {
      verdict = "EXCELLENT";
      verdictText = "Juda istiqbolli: Pilot loyihaga to'liq tavsiya qilinadi";
    } else if (overallScore < 65) {
      verdict = "NEEDS_REVISION";
      verdictText = "Qayta ko'rib chiqish talab etiladi: Texnik va byudjet aniqliklari kerak";
    }

    recommendations.push("Muammo egasi va yechimchi o'rtasida texnik brifing hamda shartnoma talablarini kelishib oling");
    recommendations.push("1-bosqichda Farg'ona hududidagi ob'ektda MVP sinovini yo'lga qo'ying");

    nextSteps.push("Yechimchini Shortlistga kiritish yoki suhbatga chaqirish");
    nextSteps.push("Amaliy tajriba o'tkaziladigan lokatsiya va mas'ullarni tasdiqlash");
    nextSteps.push("Pilot loyiha shartnomasi va KPI ko'rsatkichlarini imzolash");

    return {
      overallScore,
      feasibilityScore,
      innovationScore,
      costEfficiencyScore: costScore,
      verdict,
      verdictText,
      summary: `AI tahlili natijalariga ko'ra, taqdim etilgan "${input.solutionTitle}" yechimi muammoni hal qilishda ${overallScore}% ijobiy natijadorlik ko'rsatmoqda. Texnik yondashuv amaliyotga tatbiq etish uchun mos va resurslar samarali rejalashtirilgan.`,
      strengths,
      weaknesses: weaknesses.length > 0 ? weaknesses : ["Jiddiy texnik kamchiliklar aniqlanmadi"],
      recommendations,
      pilotReadiness: overallScore >= 80 ? "Pilot sinoviga tayyor (85-95%)" : "Qo'shimcha aniqliklar kiritilgach pilotga tayyor",
      nextSteps,
    };
  }
}
