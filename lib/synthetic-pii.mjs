/** Synthetic UK-style PII for demo databases only. Not real individuals. */

const FIRST_NAMES = [
  "Gwen",
  "Rhys",
  "Anwen",
  "Ioan",
  "Catrin",
  "Owain",
  "Eleri",
  "Dafydd",
  "Megan",
  "Hywel",
  "Siân",
  "Gareth",
  "Lowri",
  "Alun",
  "Bethan",
];

const LAST_NAMES = [
  "Jones",
  "Williams",
  "Davies",
  "Evans",
  "Thomas",
  "Roberts",
  "Lewis",
  "Hughes",
  "Morgan",
  "Griffiths",
  "Edwards",
  "Owen",
  "Price",
  "Phillips",
  "Powell",
];

const POSTCODE_AREAS = ["CF10", "SA1", "NP20", "LL57", "SY23", "LD1", "HR3", "NP44"];

export const PII_FIELD_NAMES = [
  "first_name",
  "last_name",
  "nhs_number",
  "date_of_birth",
  "postcode",
  "email",
  "phone",
];

function nhsCheckDigit(first9) {
  const weights = [10, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(first9[i]) * weights[i];
  const rem = sum % 11;
  const check = 11 - rem;
  if (check === 11) return "0";
  if (check === 10) return null;
  return String(check);
}

/** Valid-format NHS number; synthetic base derived from index. */
export function syntheticNhsNumber(index) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const seed = 400_000_000 + ((index * 7919 + attempt * 131) % 599_999_999);
    const first9 = String(seed).padStart(9, "0").slice(-9);
    const check = nhsCheckDigit(first9);
    if (!check) continue;
    const ten = first9 + check;
    return `${ten.slice(0, 3)} ${ten.slice(3, 6)} ${ten.slice(6, 10)}`;
  }
  return "943 476 5919";
}

export function syntheticDateOfBirth(index) {
  const year = 1944 + (index % 56);
  const month = (index % 12) + 1;
  const day = (index % 27) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function syntheticPostcode(index) {
  const area = POSTCODE_AREAS[index % POSTCODE_AREAS.length];
  const sector = (index % 9) + 1;
  const unit = String.fromCharCode(65 + (index % 26)) + String.fromCharCode(65 + ((index + 7) % 26));
  return `${area} ${sector}${unit}`;
}

export function syntheticPhone(index) {
  const tail = String(700_000_000 + (index * 17_371) % 99_999_999).padStart(9, "0");
  return `+447${tail.slice(0, 9)}`;
}

export function syntheticEmail(firstName, lastName, id) {
  const local = `${firstName}.${lastName}.${id.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}`;
  return `${local}@example.nhs.uk`;
}

export function syntheticPii(index) {
  const first_name = FIRST_NAMES[index % FIRST_NAMES.length];
  const last_name = LAST_NAMES[(index + 3) % LAST_NAMES.length];
  const nhs_number = syntheticNhsNumber(index);
  const date_of_birth = syntheticDateOfBirth(index);
  const postcode = syntheticPostcode(index);
  const phone = syntheticPhone(index);
  return {
    first_name,
    last_name,
    nhs_number,
    date_of_birth,
    postcode,
    phone,
    email: syntheticEmail(first_name, last_name, String(index)),
  };
}

export function attachPii(row, index) {
  return { ...row, ...syntheticPii(index) };
}
