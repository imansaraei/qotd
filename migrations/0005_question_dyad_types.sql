-- Add dyad_types column to support questions targeting multiple dyad types via checkboxes.
ALTER TABLE daily_questions ADD COLUMN dyad_types TEXT;
