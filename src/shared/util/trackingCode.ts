// Pesos oficiais do padrão UPU S10 para os 8 dígitos do número de série.
const S10_WEIGHTS = [8, 6, 4, 2, 3, 5, 9, 7];

const S10_FORMAT = /^[A-Z]{2}[0-9]{9}[A-Z]{2}$/;

/**
 * Valida o dígito verificador de um código de rastreio no padrão UPU S10
 * (usado pelos Correios: 2 letras, 8 dígitos de série, 1 dígito verificador
 * e 2 letras do país). Rejeitar localmente um código digitado errado evita
 * gastar uma chamada da API de rastreio com ele.
 */
export function isValidTrackingCode(code: string): boolean {
  const normalized = code.trim().toUpperCase();
  if (!S10_FORMAT.test(normalized)) return false;

  const digits = normalized.slice(2, 11).split('').map(Number);
  const sum = S10_WEIGHTS.reduce(
    (acc, weight, index) => acc + weight * digits[index],
    0,
  );

  const remainder = sum % 11;
  let expected = 11 - remainder;
  if (expected === 10) expected = 0;
  if (expected === 11) expected = 5;

  return digits[8] === expected;
}

/**
 * Indica se a descrição do último evento corresponde a uma entrega concluída
 * (ao destinatário ou devolvida ao remetente). Pacotes entregues deixam de ser
 * monitorados para não consumir a cota da API.
 */
export function isDeliveredStatus(description?: string | null): boolean {
  if (!description) return false;
  const normalized = description
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
  return normalized.startsWith('objeto entregue');
}
