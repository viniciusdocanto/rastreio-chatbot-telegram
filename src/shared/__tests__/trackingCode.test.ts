import { describe, it, expect } from 'vitest';
import { isValidTrackingCode, isDeliveredStatus } from '../util/trackingCode';

describe('trackingCode', () => {
  it('should accept codes with a valid S10 check digit', () => {
    expect(isValidTrackingCode('AA123456785BR')).toBe(true);
    expect(isValidTrackingCode('aa123456785br')).toBe(true);
    // Resto 0 -> dígito 5; resto 1 -> dígito 0.
    expect(isValidTrackingCode('AA000000005BR')).toBe(true);
    expect(isValidTrackingCode('AA700000000BR')).toBe(true);
  });

  it('should accept valid S10 codes', () => {
    // Códigos fictícios, com dígito verificador calculado pelo algoritmo S10.
    expect(isValidTrackingCode('AB876543216BR')).toBe(true);
    expect(isValidTrackingCode('AC000000014BR')).toBe(true);
  });

  it('should reject codes with a wrong check digit or format', () => {
    expect(isValidTrackingCode('AA123456789BR')).toBe(false);
    expect(isValidTrackingCode('AA12345678BR')).toBe(false);
    expect(isValidTrackingCode('texto')).toBe(false);
  });

  it('should detect delivered statuses', () => {
    expect(isDeliveredStatus('Objeto entregue ao destinatário')).toBe(true);
    expect(isDeliveredStatus('Objeto entregue ao remetente')).toBe(true);
    expect(isDeliveredStatus('Objeto saiu para entrega ao destinatário')).toBe(false);
    expect(isDeliveredStatus('Objeto não entregue - carteiro não atendido')).toBe(false);
    expect(isDeliveredStatus(null)).toBe(false);
  });
});
