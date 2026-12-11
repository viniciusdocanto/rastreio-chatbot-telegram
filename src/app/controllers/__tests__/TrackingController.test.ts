import { describe, it, expect, vi, beforeEach } from 'vitest';
import TrackingController from '../TrackingController';
import { messages } from '../../../shared/messages';

// Mock glogal fetch
global.fetch = vi.fn();
process.env.TRACKING_API_TOKEN = 'test_token';

describe('TrackingController', () => {
    beforeEach(() => {
        TrackingController.resetState();
        vi.mocked(global.fetch).mockReset();
    });

    it('should return INVALID_CODE on 404 response', async () => {
        (global.fetch as any).mockResolvedValue({
            ok: false,
            status: 404,
            text: async () => "Not Found"
        });
        
        const response = await TrackingController.index('INVALIDCODEBR');
        expect(response).toBe(messages.INVALID_CODE);
    });

    it('should return tracking information on valid response', async () => {
        (global.fetch as any).mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                json: JSON.stringify({
                    eventos: [
                        {
                            dtHrCriado: { date: "2026-01-01 10:00:00" },
                            descricao: "Objeto Entregue",
                            unidade: {
                                endereco: {
                                    cidade: "SÃO PAULO",
                                    uf: "SP"
                                }
                            }
                        }
                    ]
                })
            })
        });
        
        const response = await TrackingController.index('AA123456789BR');
        expect(response).toContain('Objeto Entregue');
        expect(response).toContain('SÃO PAULO / SP');
        expect(response).toContain('2026');
    });

    it('should return no updates message when events list is empty', async () => {
        (global.fetch as any).mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                objetos: [{
                    eventos: []
                }]
            })
        });
        
        const response = await TrackingController.index('AA123456789BR');
        expect(response).toContain('Ainda não há atualizações');
    });

    it('should flag isError as false on a valid response', async () => {
        (global.fetch as any).mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                json: JSON.stringify({
                    eventos: [
                        {
                            dtHrCriado: { date: "2026-01-01 10:00:00" },
                            descricao: "Objeto Entregue",
                            unidade: {
                                endereco: {
                                    cidade: "SÃO PAULO",
                                    uf: "SP"
                                }
                            }
                        }
                    ]
                })
            })
        });

        const response = await TrackingController.getRawData('AA123456789BR');
        expect(response.isError).toBe(false);
    });

    it('should flag isError as true on 429 response', async () => {
        (global.fetch as any).mockResolvedValue({
            ok: false,
            status: 429,
            text: async () => "Too Many Requests"
        });

        const response = await TrackingController.getRawData('AA123456789BR');
        expect(response.isError).toBe(true);
        expect(response.message).toContain('congestionado');
    });

    it('should flag isError as true on 404 response', async () => {
        (global.fetch as any).mockResolvedValue({
            ok: false,
            status: 404,
            text: async () => "Not Found"
        });

        const response = await TrackingController.getRawData('INVALIDCODEBR');
        expect(response.isError).toBe(true);
        expect(response.message).toBe(messages.INVALID_CODE);
    });
    const validResponse = (descricao: string) => ({
        ok: true,
        status: 200,
        json: async () => ({
            json: JSON.stringify({
                eventos: [
                    {
                        dtHrCriado: { date: "2026-01-01 10:00:00" },
                        descricao,
                        unidade: { endereco: { cidade: "SAO PAULO", uf: "SP" } }
                    }
                ]
            })
        })
    });

    it('should serve repeated queries from cache without calling the API again', async () => {
        (global.fetch as any).mockResolvedValue(validResponse("Objeto em trânsito"));

        await TrackingController.getRawData('AA123456785BR');
        await TrackingController.getRawData('aa123456785br');

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(TrackingController.isCached('AA123456785BR')).toBe(true);
    });

    it('should share a single API call between simultaneous queries', async () => {
        (global.fetch as any).mockResolvedValue(validResponse("Objeto em trânsito"));

        await Promise.all([
            TrackingController.getRawData('AA123456785BR'),
            TrackingController.getRawData('AA123456785BR'),
        ]);

        expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('should not cache errors', async () => {
        (global.fetch as any).mockResolvedValue({ ok: false, status: 500, statusText: 'err' });

        await TrackingController.getRawData('AA123456785BR');
        await TrackingController.getRawData('AA123456785BR');

        expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('should pause API calls after a 429', async () => {
        (global.fetch as any).mockResolvedValue({ ok: false, status: 429 });

        const first = await TrackingController.getRawData('AA123456785BR');
        const second = await TrackingController.getRawData('BB000000000BR');

        expect(first.errorKind).toBe('rate_limited');
        expect(second.errorKind).toBe('rate_limited');
        expect(TrackingController.isPaused()).toBe(true);
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('should flag delivered packages', async () => {
        (global.fetch as any).mockResolvedValue(validResponse("Objeto entregue ao destinatário"));

        const result = await TrackingController.getRawData('AA123456785BR');
        expect(result.isDelivered).toBe(true);
    });

    it('should escape HTML coming from the API', async () => {
        (global.fetch as any).mockResolvedValue(validResponse("Objeto <em> trânsito & cia"));

        const result = await TrackingController.getRawData('AA123456785BR');
        expect(result.message).toContain('Objeto &lt;em&gt; trânsito &amp; cia');
    });
});
