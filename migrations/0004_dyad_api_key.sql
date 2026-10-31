-- Allow setting a per-dyad Gemini API key from the Admin console.
ALTER TABLE dyads ADD COLUMN api_key TEXT;
