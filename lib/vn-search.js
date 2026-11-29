const VN_CHAR_PAIRS = [
  ['àáảãạăằắẳẵặâầấẩẫậ', 'a'],
  ['đ', 'd'],
  ['èéẻẽẹêềếểễệ', 'e'],
  ['ìíỉĩị', 'i'],
  ['òóỏõọôồốổỗộơờớởỡợ', 'o'],
  ['ùúủũụưừứửữự', 'u'],
  ['ỳýỷỹỵ', 'y']
];

export const VN_ACCENT_FROM = VN_CHAR_PAIRS.map(([chars]) => chars).join('');
export const VN_ACCENT_TO = VN_CHAR_PAIRS.map(([chars, plain]) => plain.repeat(chars.length)).join('');

export function normalizeVnSearch(text) {
  return String(text || '')
    .trim()
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}
