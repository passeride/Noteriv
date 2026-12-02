export const MAX_IMAGE_BASE64 = 1_950_000;

const LANGUAGES = new Set(["auto", "no", "en"]);

export async function readHandwriting(image: string, project: string, apiKey: string, language = "auto"): Promise<string> {
  if (typeof image !== "string" || !image || image.length > MAX_IMAGE_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    throw new Error("Bildet kan ikke sendes til OCR.");
  }
  if (typeof project !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) ||
      typeof apiKey !== "string" || !/^[A-Za-z0-9_-]{20,120}$/.test(apiKey)) {
    throw new Error("Sjekk prosjekt-ID og API-nøkkel for Google Cloud Vision.");
  }
  if (!LANGUAGES.has(language)) throw new Error("Ukjent OCR-språk.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  const url = `https://eu-vision.googleapis.com/v1/projects/${project}/locations/eu/images:annotate`;
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          requests: [{
            image: { content: image },
            features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
            ...(language === "auto" ? {} : { imageContext: { languageHints: [language] } }),
          }],
        }),
      });
    } catch {
      throw new Error(controller.signal.aborted ? "OCR-kallet tok for lang tid." : "Kunne ikke nå Google Cloud Vision.");
    }
    if ([400, 401, 403].includes(response.status)) {
      throw new Error("Google Cloud Vision avviste forespørselen. Sjekk prosjekt-ID, API-nøkkel og at Vision API er aktivert.");
    }
    if (response.status === 429) throw new Error("Google Cloud Vision har nådd bruksgrensen.");
    if (!response.ok) throw new Error(`Google Cloud Vision svarte med HTTP ${response.status}.`);
    const result = (await response.json()).responses?.[0];
    if (!result || result.error) throw new Error("Google Cloud Vision kunne ikke lese dette bildet.");
    const text = result.fullTextAnnotation?.text ?? "";
    return typeof text === "string" ? text.trim() : "";
  } finally {
    clearTimeout(timer);
  }
}
