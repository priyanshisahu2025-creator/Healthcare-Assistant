const express = require("express");
const axios = require("axios");
const multer = require("multer");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

// File memory mein rahegi, disk pe save nahi hogi
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // max 5MB
});

const PY_URL = process.env.PY_SERVICE_URL || "http://127.0.0.1:8000/evaluate";

// Har drug ka main gene (risk_service.py ke map ke hisaab se)
const DRUG_GENE = {
  CLOPIDOGREL: "CYP2C19",
  CODEINE: "CYP2D6",
  WARFARIN: "CYP2C19", // clinically CYP2C9 hota hai, CPIC se verify karna
};

// VCF se diplotype nikalo.
// Expected INFO format: GENE=CYP2C19;STAR=*2  aur GT = 0/1 ya 1/1
function parseVCF(text, targetGene) {
  const stars = [];

  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;

    const cols = line.split("\t");
    if (cols.length < 8) continue;

    const info = cols[7];
    const geneMatch = info.match(/GENE=([^;]+)/i);
    const starMatch = info.match(/STAR=([^;]+)/i);
    if (!geneMatch || !starMatch) continue;
    if (geneMatch[1].toUpperCase() !== targetGene) continue;

    const gt = (cols[9] || "").split(":")[0]; // e.g. "0/1"
    const star = starMatch[1];

    if (gt === "1/1" || gt === "1|1") {
      stars.push(star, star);
    } else if (["0/1", "1/0", "0|1", "1|0"].includes(gt)) {
      stars.push("*1", star);
    }
  }

  if (stars.length === 0) return "*1/*1"; // koi variant nahi = normal
  return `${stars[0]}/${stars[1] || "*1"}`;
}

// POST /api/risk/analyze
router.post("/analyze", protect, upload.single("file"), async (req, res) => {
  try {
    const drug = (req.body.drug || "").trim().toUpperCase();
    if (!drug) {
      return res.status(400).json({ message: "Drug name required" });
    }

    const gene = DRUG_GENE[drug];
    if (!gene) {
      return res.status(400).json({
        message: `Drug not supported. Use: ${Object.keys(DRUG_GENE).join(", ")}`,
      });
    }

    // File ho to parse karo, warna body se diplotype lo
    let diplotype = req.body.diplotype || "*1/*1";
    if (req.file) {
      diplotype = parseVCF(req.file.buffer.toString("utf-8"), gene);
    }

    const { data } = await axios.post(
      PY_URL,
      {
        patient_id: String(req.user._id),
        drug,
        gene,
        diplotype,
      },
      { timeout: 15000 }
    );

    res.json({ ...data, gene, diplotype });
  } catch (err) {
    console.error("Risk error:", err.response?.data || err.message);
    res.status(500).json({
      message: "Risk service error (Python service chal rahi hai?)",
    });
  }
});

module.exports = router;