#!/usr/bin/env node
/**
 * Generate demo databases for every @affix-io/sdk-light data-check adapter.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../lib/config.mjs";
import { attachPii } from "../lib/synthetic-pii.mjs";

const RECORD_COUNT = 150;
const LARGE_XML_COUNT = 600;

const STATUSES = [
  "in_ed",
  "discharged",
  "waiting",
  "transferred",
  "home",
  "held",
  "approved",
  "declined",
];

const WARDS = [
  "A&E",
  "Ward 1",
  "Ward 2",
  "Ward 3",
  "Ward 4",
  "Ward 5",
  "Ward 6",
  "Ward 7",
  "MAU",
  "Resus",
  "OPD",
  "Discharge Lounge",
  "AE01",
  "HOME",
];

const SITES = ["GGH", "WGH", "BGH", "UHW", "Morriston", "Singleton"];

function pick(arr, i) {
  return arr[i % arr.length];
}

function padRight(s, len) {
  return String(s).slice(0, len).padEnd(len, " ");
}

function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function pickSampleId(rows, status = "in_ed") {
  const hit = rows.find((r) => r.status === status);
  return hit?.id ?? rows[0].id;
}

function pickSampleRequired(rows, sampleId) {
  const row = rows.find((r) => r.id === sampleId);
  return row?.status ?? "in_ed";
}

function makeRecords(prefix, count = RECORD_COUNT) {
  const rows = [];
  for (let i = 1; i <= count; i++) {
    const id = `${prefix}-${String(i).padStart(4, "0")}`;
    rows.push(
      attachPii(
        {
          id,
          status: pick(STATUSES, i),
          ward: pick(WARDS, i + 3),
          site: pick(SITES, i + 7),
          episode: `E-${1000 + i}`,
          pathway: i % 2 === 0 ? "elective" : "emergency",
          board: pick(["hywel_dda", "cardiff_vale", "cwm_taf", "swansea_bay"], i),
        },
        i,
      ),
    );
  }
  return rows;
}

function writeDbf(path, rows) {
  const fields = [
    { name: "ID", length: 12 },
    { name: "STATUS", length: 12 },
    { name: "WARD", length: 12 },
    { name: "SITE", length: 8 },
  ];
  const numRecords = rows.length;
  const headerLen = 32 + fields.length * 32 + 1;
  const recordLen = 1 + fields.reduce((s, f) => s + f.length, 0);
  const buf = Buffer.alloc(headerLen + numRecords * recordLen);

  buf[0] = 0x03;
  const now = new Date();
  buf[1] = now.getFullYear() - 1900;
  buf[2] = now.getMonth() + 1;
  buf[3] = now.getDate();
  buf.writeUInt32LE(numRecords, 4);
  buf.writeUInt16LE(headerLen, 8);
  buf.writeUInt16LE(recordLen, 10);

  let pos = 32;
  let fieldOffset = 1;
  for (const f of fields) {
    buf.write(f.name.padEnd(11, "\0").slice(0, 11), pos, "ascii");
    buf[pos + 11] = 0x43;
    buf[pos + 16] = f.length;
    buf[pos + 18] = fieldOffset;
    fieldOffset += f.length;
    pos += 32;
  }
  buf[pos] = 0x0d;

  let recPos = headerLen;
  for (const row of rows) {
    buf[recPos] = 0x20;
    let off = 1;
    buf.write(padRight(row.id, 12), recPos + off, "ascii");
    off += 12;
    buf.write(padRight(row.status, 12), recPos + off, "ascii");
    off += 12;
    buf.write(padRight(row.ward, 12), recPos + off, "ascii");
    off += 12;
    buf.write(padRight(row.site, 8), recPos + off, "ascii");
    recPos += recordLen;
  }
  writeFileSync(path, buf);
}

function buildXmlRecords(rows, rootTag = "patients", recordTag = "patient") {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<${rootTag} xmlns="urn:affix-io:testing:patients" generated="${new Date().toISOString()}">`,
  ];
  for (const row of rows) {
    lines.push(`  <${recordTag}>`);
    lines.push(`    <id>${escapeXml(row.id)}</id>`);
    lines.push(`    <status>${escapeXml(row.status)}</status>`);
    lines.push(`    <ward>${escapeXml(row.ward)}</ward>`);
    lines.push(`    <site>${escapeXml(row.site)}</site>`);
    lines.push(`    <episode>${escapeXml(row.episode)}</episode>`);
    lines.push(`    <pathway>${escapeXml(row.pathway)}</pathway>`);
    lines.push(`    <board>${escapeXml(row.board)}</board>`);
    lines.push(`    <first_name>${escapeXml(row.first_name)}</first_name>`);
    lines.push(`    <last_name>${escapeXml(row.last_name)}</last_name>`);
    lines.push(`    <nhs_number>${escapeXml(row.nhs_number)}</nhs_number>`);
    lines.push(`    <date_of_birth>${escapeXml(row.date_of_birth)}</date_of_birth>`);
    lines.push(`    <postcode>${escapeXml(row.postcode)}</postcode>`);
    lines.push(`    <email>${escapeXml(row.email)}</email>`);
    lines.push(`    <phone>${escapeXml(row.phone)}</phone>`);
    lines.push(`    <lastUpdated>${new Date(Date.now() - row.id.length * 60000).toISOString()}</lastUpdated>`);
    lines.push(`  </${recordTag}>`);
  }
  lines.push(`</${rootTag}>`);
  return lines.join("\n");
}

function main() {
  const modernDir = join(DATA_DIR, "modern");
  const legacyDir = join(DATA_DIR, "legacy");
  const sqlDir = join(DATA_DIR, "sql");
  mkdirSync(modernDir, { recursive: true });
  mkdirSync(legacyDir, { recursive: true });
  mkdirSync(sqlDir, { recursive: true });

  const jsonRows = makeRecords("P");
  const csvRows = makeRecords("C");
  const tsvRows = makeRecords("T");
  const pipeRows = makeRecords("PIPE");
  const scsvRows = makeRecords("S");
  const fwRows = makeRecords("FW");
  const dbfRows = makeRecords("D");
  const ldifRows = makeRecords("L");
  const iniRows = makeRecords("I");
  const xmlRows = makeRecords("X");
  const mongoRows = makeRecords("M");
  const redisRows = makeRecords("R");
  const sqlRows = makeRecords("SQL");
  const largeXmlRows = makeRecords("XL", LARGE_XML_COUNT);

  writeFileSync(join(modernDir, "patients.json"), JSON.stringify(jsonRows, null, 2));

  const kv = {};
  for (const row of jsonRows) {
    kv[row.id] = {
      status: row.status,
      pathway: row.pathway,
      board: row.board,
      ward: row.ward,
      site: row.site,
      first_name: row.first_name,
      last_name: row.last_name,
      nhs_number: row.nhs_number,
      date_of_birth: row.date_of_birth,
      postcode: row.postcode,
      email: row.email,
      phone: row.phone,
    };
  }
  kv["KV-SCALAR-01"] = "held";
  kv["KV-SCALAR-02"] = "approved";
  writeFileSync(join(modernDir, "key-value.json"), JSON.stringify(kv, null, 2));

  const mongoDocs = mongoRows.map((row, i) => ({
    _id: { $oid: `65a1b2c3d4e5f6789012${String(i + 1).padStart(4, "0")}` },
    ...row,
  }));
  writeFileSync(join(modernDir, "mongo-patients.json"), JSON.stringify(mongoDocs, null, 2));
  writeFileSync(
    join(modernDir, "patients.ndjson"),
    "\n" + mongoDocs.map((d) => JSON.stringify(d)).join("\n") + "\n",
  );

  const redisLines = [];
  for (let i = 0; i < redisRows.length; i++) {
    const row = redisRows[i];
    if (i % 3 === 0) {
      redisLines.push(`SET ${row.id} ${JSON.stringify(row)}`);
    } else if (i % 3 === 1) {
      redisLines.push(
        `${row.id} status=${row.status} ward=${row.ward} site=${row.site} nhs_number=${row.nhs_number.replace(/\s/g, "")}`,
      );
    } else {
      redisLines.push(`SET ${row.id} ${JSON.stringify(row)}`);
    }
  }
  writeFileSync(join(modernDir, "redis-export.txt"), redisLines.join("\n") + "\n");

  const piiCols = (r) =>
    `${r.first_name},${r.last_name},${r.nhs_number},${r.date_of_birth},${r.postcode},${r.email},${r.phone}`;

  const csvHeader =
    "id,status,ward,site,episode,pathway,board,first_name,last_name,nhs_number,date_of_birth,postcode,email,phone\n";
  writeFileSync(
    join(legacyDir, "patients.csv"),
    csvHeader +
      csvRows
        .map(
          (r) =>
            `${r.id},${r.status},${r.ward},${r.site},${r.episode},${r.pathway},${r.board},${piiCols(r)}`,
        )
        .join("\n") +
      "\n",
  );

  writeFileSync(
    join(legacyDir, "patients.tsv"),
    "id\tstatus\tward\tsite\tfirst_name\tlast_name\tnhs_number\tdate_of_birth\tpostcode\temail\tphone\n" +
      tsvRows
        .map(
          (r) =>
            `${r.id}\t${r.status}\t${r.ward}\t${r.site}\t${r.first_name}\t${r.last_name}\t${r.nhs_number}\t${r.date_of_birth}\t${r.postcode}\t${r.email}\t${r.phone}`,
        )
        .join("\n") +
      "\n",
  );

  writeFileSync(
    join(legacyDir, "patients.pipe"),
    "#id|status|ward|site|episode|first_name|last_name|nhs_number|date_of_birth|postcode|email|phone\n" +
      pipeRows
        .map(
          (r) =>
            `${r.id}|${r.status}|${r.ward}|${r.site}|${r.episode}|${r.first_name}|${r.last_name}|${r.nhs_number}|${r.date_of_birth}|${r.postcode}|${r.email}|${r.phone}`,
        )
        .join("\n") +
      "\n",
  );

  writeFileSync(
    join(legacyDir, "patients.scsv"),
    "id;status;ward;site;first_name;last_name;nhs_number;date_of_birth;postcode;email;phone\n" +
      scsvRows
        .map(
          (r) =>
            `${r.id};${r.status};${r.ward};${r.site};${r.first_name};${r.last_name};${r.nhs_number};${r.date_of_birth};${r.postcode};${r.email};${r.phone}`,
        )
        .join("\n") +
      "\n",
  );

  const fwLines = fwRows.map(
    (r) =>
      padRight(r.id, 8) +
      padRight(r.status, 8) +
      padRight(r.ward.slice(0, 4), 4) +
      padRight(r.site.slice(0, 4), 4),
  );
  writeFileSync(join(legacyDir, "patients.fw"), fwLines.join("\n") + "\n");

  writeDbf(join(legacyDir, "patients.dbf"), dbfRows);

  writeFileSync(join(legacyDir, "patients.xml"), buildXmlRecords(xmlRows));

  const ldifBlocks = ldifRows.map((row) =>
    [
      `# Record ${row.id}`,
      `dn: uid=${row.id},ou=patients,o=nhs-test`,
      `uid: ${row.id}`,
      `status: ${row.status}`,
      `ward: ${row.ward}`,
      `site: ${row.site}`,
      `episode: ${row.episode}`,
      `givenName: ${row.first_name}`,
      `sn: ${row.last_name}`,
      `nhsNumber: ${row.nhs_number}`,
      `dateOfBirth: ${row.date_of_birth}`,
      `postalCode: ${row.postcode}`,
      `mail: ${row.email}`,
      `telephoneNumber: ${row.phone}`,
    ].join("\n"),
  );
  writeFileSync(join(legacyDir, "patients.ldif"), "# LDIF export\n\n" + ldifBlocks.join("\n\n") + "\n");

  const iniSections = iniRows.map((row) =>
    [
      `[${row.id}]`,
      `status=${row.status}`,
      `ward=${row.ward}`,
      `site=${row.site}`,
      `episode=${row.episode}`,
      `first_name=${row.first_name}`,
      `last_name=${row.last_name}`,
      `nhs_number=${row.nhs_number}`,
      `date_of_birth=${row.date_of_birth}`,
      `postcode=${row.postcode}`,
      `email=${row.email}`,
      `phone=${row.phone}`,
    ].join("\n"),
  );
  writeFileSync(join(legacyDir, "patients.ini"), "; Historic INI-style PAS\n\n" + iniSections.join("\n\n") + "\n");

  writeFileSync(join(DATA_DIR, "patients-large.xml"), buildXmlRecords(largeXmlRows, "registry", "patient"));

  const sqlLines = [
    "-- Generated relational demo",
    "CREATE TABLE IF NOT EXISTS patients (",
    "  id TEXT PRIMARY KEY,",
    "  status TEXT NOT NULL,",
    "  ward TEXT,",
    "  site TEXT,",
    "  episode TEXT,",
    "  pathway TEXT,",
    "  board TEXT,",
    "  first_name TEXT,",
    "  last_name TEXT,",
    "  nhs_number TEXT,",
    "  date_of_birth TEXT,",
    "  postcode TEXT,",
    "  email TEXT,",
    "  phone TEXT",
    ");",
    "",
    "CREATE TABLE IF NOT EXISTS PAS_EPISODE (",
    "  EPISODE_ID TEXT PRIMARY KEY,",
    "  status TEXT,",
    "  ward TEXT,",
    "  site TEXT",
    ");",
    "",
  ];
  for (const row of sqlRows) {
    const esc = (v) => String(v).replace(/'/g, "''");
    sqlLines.push(
      `INSERT INTO patients (id, status, ward, site, episode, pathway, board, first_name, last_name, nhs_number, date_of_birth, postcode, email, phone) VALUES ('${esc(row.id)}', '${esc(row.status)}', '${esc(row.ward)}', '${esc(row.site)}', '${esc(row.episode)}', '${esc(row.pathway)}', '${esc(row.board)}', '${esc(row.first_name)}', '${esc(row.last_name)}', '${esc(row.nhs_number)}', '${esc(row.date_of_birth)}', '${esc(row.postcode)}', '${esc(row.email)}', '${esc(row.phone)}');`,
    );
  }
  for (let i = 0; i < 50; i++) {
    const ep = `ORA-${String(i + 1).padStart(3, "0")}`;
    sqlLines.push(
      `INSERT INTO PAS_EPISODE (EPISODE_ID, status, ward, site) VALUES ('${ep}', '${pick(STATUSES, i)}', '${pick(WARDS, i)}', '${pick(SITES, i)}');`,
    );
  }
  writeFileSync(join(sqlDir, "patients.sql"), sqlLines.join("\n") + "\n");

  const manifest = {
    generated_at: new Date().toISOString(),
    record_counts: {
      default: RECORD_COUNT,
      large_xml: LARGE_XML_COUNT,
    },
    stores: (() => {
      const jsonSample = pickSampleId(jsonRows);
      const mongoSample = pickSampleId(mongoRows);
      const csvSample = pickSampleId(csvRows);
      const fwSample = pickSampleId(fwRows);
      const entries = [
        { kind: "json", path: "modern/patients.json", rows: jsonRows, sample_id: jsonSample },
        { kind: "key_value", path: "modern/key-value.json", rows: jsonRows, sample_id: jsonSample },
        { kind: "mongo", path: "modern/mongo-patients.json", rows: mongoRows, sample_id: mongoSample, idField: "id" },
        { kind: "redis_export", path: "modern/redis-export.txt", rows: redisRows, sample_id: pickSampleId(redisRows) },
        { kind: "csv", path: "legacy/patients.csv", rows: csvRows, sample_id: csvSample },
        { kind: "tsv", path: "legacy/patients.tsv", rows: tsvRows, sample_id: pickSampleId(tsvRows) },
        { kind: "pipe", path: "legacy/patients.pipe", rows: pipeRows, sample_id: pickSampleId(pipeRows) },
        { kind: "semicolon", path: "legacy/patients.scsv", rows: scsvRows, sample_id: pickSampleId(scsvRows) },
        {
          kind: "fixed_width",
          path: "legacy/patients.fw",
          rows: fwRows,
          sample_id: fwSample,
          fixedFields: [
            { name: "id", start: 0, length: 8 },
            { name: "status", start: 8, length: 8 },
            { name: "ward", start: 16, length: 4 },
            { name: "site", start: 20, length: 4 },
          ],
        },
        { kind: "dbf", path: "legacy/patients.dbf", rows: dbfRows, sample_id: pickSampleId(dbfRows), idField: "ID" },
        { kind: "xml", path: "legacy/patients.xml", rows: xmlRows, sample_id: pickSampleId(xmlRows) },
        { kind: "xml", path: "patients-large.xml", rows: largeXmlRows, sample_id: pickSampleId(largeXmlRows), label: "large_xml" },
        { kind: "ldif", path: "legacy/patients.ldif", rows: ldifRows, sample_id: pickSampleId(ldifRows), idField: "uid" },
        { kind: "ini", path: "legacy/patients.ini", rows: iniRows, sample_id: pickSampleId(iniRows) },
        { kind: "sql_script", path: "sql/patients.sql", rows: sqlRows, sample_id: pickSampleId(sqlRows) },
        { kind: "oracle", path: "sql/patients.sql", table: "PAS_EPISODE", idColumn: "EPISODE_ID", sample_id: "ORA-001", sample_required: "in_ed" },
      ];
      return entries.map(({ rows, ...rest }) => ({
        ...rest,
        sample_required: rest.sample_required ?? pickSampleRequired(rows ?? sqlRows, rest.sample_id),
      }));
    })(),
  };
  writeFileSync(join(DATA_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));

  console.log(`Generated ${RECORD_COUNT} records per format (+ ${LARGE_XML_COUNT} in patients-large.xml)`);
  console.log(`Output: ${DATA_DIR}`);
}

main();
