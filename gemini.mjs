#!/usr/bin/env node
import { GoogleGenerativeAI } from "@google/generative-ai";
import fs from "fs";
import path from "path";
import process from "process";
import readline from "readline";

// Load API key
const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error(" Error: GEMINI_API_KEY is not set.");
  process.exit(1);
}

// Initialize Gemini client
const genAI = new GoogleGenerativeAI(API_KEY);

// Parse CLI arguments
const [, , promptArg, fileArg] = process.argv;

if (!promptArg) {
  console.error("Usage: gemini <prompt> [file]");
  process.exit(1);
}

let filePath = null;
let fileContent = "";

// If file is provided, read it
if (fileArg) {
  filePath = path.resolve(fileArg);
  if (!fs.existsSync(filePath)) {
    console.error(` File not found: ${filePath}`);
    process.exit(1);
  }

  const stats = fs.statSync(filePath);
  if (!stats.isFile()) {
    console.error(` Path is not a file: ${filePath}`);
    process.exit(1);
  }

  fileContent = fs.readFileSync(filePath, "utf-8");
  console.log(` File "${filePath}" read successfully. Length: ${fileContent.length} chars`);
}

// Get today's date from system
const todayDate = new Date().toLocaleDateString('en-US', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric'
});

// If the prompt is about today's date, inject the system date
let enhancedPrompt = promptArg;
if (/\btoday'?s date\b/i.test(promptArg)) {
  enhancedPrompt = `Today is ${todayDate}. You must use this date when answering.\n\n${promptArg}`;
}

// Combine with file content if provided
const finalPrompt = fileContent
  ? `${enhancedPrompt}\n\nFile content:\n${fileContent}`
  : enhancedPrompt;

// Sleep helper
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Prompt helper
function askQuestion(query) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise(resolve => rl.question(query, ans => {
    rl.close();
    resolve(ans.trim().toLowerCase());
  }));
}

// Run Gemini with retry system
async function runGemini(attempt = 1, maxAttempts = 5) {
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const result = await model.generateContent(finalPrompt);
    const responses = result.response.candidates || [];

    if (responses.length === 0) {
      console.log("⚠ No responses from Gemini.");
      return;
    }

    let newContent = responses[0].content?.parts?.[0]?.text;
    if (!newContent) {
      console.log("⚠ No text output from Gemini.");
      return;
    }

    newContent = newContent
      .replace(/```python/g, '')
      .replace(/```/g, '')
      .trim();

    if (filePath) {
      const answer = await askQuestion("Do you want to overwrite the file with this output? (yes/no): ");
      if (answer === "yes" || answer === "y") {
        fs.writeFileSync(filePath, newContent, "utf-8");
        console.log(` File "${filePath}" updated successfully!`);
        return;
      }
    }

    console.log("\n Gemini output:\n");
    console.log(newContent);

  } catch (err) {
    if ((err.message.includes("429") || err.message.includes("503")) && attempt < maxAttempts) {
      const delay = Math.min(60000, attempt * 15000); // max 60 seconds
      console.warn(`⚠ Error: ${err.message} — retrying in ${delay / 1000} seconds (attempt ${attempt}/${maxAttempts})...`);
      await sleep(delay);
      return runGemini(attempt + 1, maxAttempts);
    }

    console.error(" Error:", err.message || err);
  }
}

runGemini();
