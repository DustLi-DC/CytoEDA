PRAGMA foreign_keys = ON;
CREATE TABLE releases (
  id TEXT PRIMARY KEY, published TEXT NOT NULL,
  digest TEXT NOT NULL UNIQUE, hashes TEXT NOT NULL CHECK(json_valid(hashes)),
  rule_id TEXT NOT NULL, low REAL NOT NULL, high REAL NOT NULL,
  CHECK(low>=0 AND low<high AND high<=1)
) STRICT;
CREATE TABLE cases (
  release TEXT REFERENCES releases(id), id TEXT NOT NULL, code TEXT NOT NULL,
  title TEXT NOT NULL, origin TEXT NOT NULL, access TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY (release,id), UNIQUE(release,code)
) STRICT;
CREATE TABLE readings (
  release TEXT NOT NULL, case_id TEXT NOT NULL, input_key TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('ref','demo')),
  expected INTEGER CHECK(expected IN (0,1)), endpoint REAL CHECK(endpoint BETWEEN 0 AND 1),
  series TEXT NOT NULL CHECK(json_array_length(series)=101),
  PRIMARY KEY(release,case_id,input_key,mode),
  FOREIGN KEY (release,case_id) REFERENCES cases(release,id),
  CHECK((input_key='--' AND expected IS NULL AND endpoint IS NULL)
     OR (input_key IN ('00','01','10','11') AND expected IS NOT NULL AND endpoint IS NOT NULL))
) STRICT;
CREATE TABLE bibliography (
  release TEXT REFERENCES releases(id), source_key TEXT NOT NULL,
  doi TEXT NOT NULL, record TEXT NOT NULL CHECK(json_valid(record)),
  PRIMARY KEY (release, source_key)
) STRICT;
CREATE VIRTUAL TABLE catalog USING fts5(release UNINDEXED, kind UNINDEXED, key, words);

