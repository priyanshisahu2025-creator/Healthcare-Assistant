const express = require("express");
const multer = require("multer");
const axios = require("axios");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// ---------- Helper: retry + fallback models ----------
const MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest"];
async function callGemini(prompt) {
  let lastErr;
  for (const model of MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const r = await axios.post(
          url,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 800 },
          },
          {
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": process.env.GEMINI_API_KEY,
            },
            timeout: 30000,
          }
        );
        return r.data?.candidates?.[0]?.content?.parts?.[0]?.text || "No recommendation";
      } catch (e) {
        lastErr = e;
        const status = e.response?.status;
        console.log(`Gemini ${model} try ${attempt} failed:`, status || e.message);
        if (status && ![429, 500, 503].includes(status)) throw e;
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  throw lastErr;
}

// ---------- Route ----------
router.post("/analyze", protect, upload.single("vcffile"), async (req, res) => {
  const drugName = req.body.drugName;

  if (!drugName) {
    return res.status(400).json({ message: "Drug name is required" });
  }

  let vcfText = "";
  if (req.file) {
    vcfText = req.file.buffer
      .toString("utf-8")
      .split("\n")
      .filter((line) => !line.startsWith("##"))
      .join("\n")
      .slice(0, 5000);
  }

  const prompt = `You are a pharmacogenomics assistant.
Drug: ${drugName}
${vcfText ? `Patient VCF data:\n${vcfText}\n` : "No VCF file provided."}

Provide:
1. Relevant genes and likely phenotype
2. Risk assessment for this drug (Safe / Adjust Dosage / Ineffective / Toxic)
3. Dosage recommendation
Keep it short and clear. End with a note that this is not a substitute for a doctor's advice.`;

  // ⬇️ Ye wahi block hai jo tumne poocha
  try {
    const text = await callGemini(prompt);
    res.json({ drug: drugName, recommendation: text });
  } catch (error) {
    console.error("Gemini error:", error.response?.data || error.message);
    res.status(503).json({
      message: "AI busy hai, thodi der baad try karo",
      detail: error.response?.data?.error?.message || error.message,
    });
  }
});

module.exports = router;