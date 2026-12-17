import { describe, expect, it, vi } from 'vitest';
import { ResourcesService, normalizeTags } from '../../src/modules/resources/resources.service.js';

describe('Asianature catalog', () => {
  it('normalizes duplicate tags for filtering', () => {
    expect(normalizeTags([' Studio ', 'studio', 'CHÂN DUNG', ''])).toEqual(['studio', 'chân dung']);
  });

  it('checks both publication state and membership before delivering a preview', async () => {
    const findOne = vi.fn(() => ({ select: () => ({ lean: async () => null }) }));
    const service = new ResourcesService(
      { findOne } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.assertPublishedMedia('asn-000001', 'media_hidden')).rejects.toThrow();
    expect(findOne).toHaveBeenCalledWith({
      code: 'ASN-000001',
      status: 'published',
      'media.mediaId': 'media_hidden',
    });
  });

  it('rejects publication without consent attestation before reading the resource', async () => {
    const findOne = vi.fn();
    const service = new ResourcesService(
      { findOne } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.publish('admin', 'resource', false, 'review')).rejects.toThrow(
      'Adult consent and distribution rights must be confirmed',
    );
    expect(findOne).not.toHaveBeenCalled();
  });
});
