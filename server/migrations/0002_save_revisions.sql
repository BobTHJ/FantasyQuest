-- Save revisions: each character's save counts its writes, so a browser left open on an old copy can't overwrite
-- progress made on another device (it must sync first).
ALTER TABLE saves ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
