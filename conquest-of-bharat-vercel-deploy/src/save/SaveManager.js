/* Portable, defensive campaign saves. Works with browser storage and can be tested in Node. */
(function (root) {
  const KEY = 'conquest_of_bharat_save_v1';
  const BACKUP_KEY = KEY + '_backup';
  const EXPORT_TAG = 'conquest-of-bharat-save';
  const getStorage = () => { try { return root.localStorage || null; } catch (_) { return null; } };
  const SaveManager = {
    key: KEY,
    backupKey: BACKUP_KEY,
    hasSave(storage) {
      try { storage = storage || getStorage(); return !!(storage && storage.getItem(KEY)); } catch (_) { return false; }
    },
    save(campaign, storage) {
      storage = storage || getStorage();
      if (!campaign || typeof campaign.toJSON !== 'function' || !storage) return false;
      try {
        const next = campaign.toJSON();
        const previous = storage.getItem(KEY);
        if (previous) storage.setItem(BACKUP_KEY, previous);
        storage.setItem(KEY, next);
        return true;
      } catch (_) { return false; }
    },
    load(data, CampaignClass, storage) {
      try {
        storage = storage || getStorage();
        const raw = storage && storage.getItem(KEY);
        if (!raw) return null;
        return CampaignClass.fromJSON(data, raw);
      } catch (_) { return null; }
    },
    exportText(campaign) {
      if (!campaign || typeof campaign.toJSON !== 'function') throw new Error('No campaign is available to export.');
      return JSON.stringify({ format: EXPORT_TAG, version: 1, exportedAt: new Date().toISOString(), campaign: JSON.parse(campaign.toJSON()) }, null, 2);
    },
    importText(text, data, CampaignClass, storage) {
      storage = storage || getStorage();
      let parsed;
      try { parsed = JSON.parse(text); } catch (_) { throw new Error('This file is not valid JSON.'); }
      const payload = parsed && parsed.format === EXPORT_TAG ? parsed.campaign : parsed;
      if (!payload || typeof payload !== 'object') throw new Error('The file does not contain a campaign save.');
      if (payload.v !== 1 || !payload.player || !data.factions[payload.player.faction] || !data.generals[payload.player.general] || !Number.isInteger(payload.turn) || payload.turn < 1 || !payload.p || !payload.f || !Array.isArray(payload.armies)) throw new Error('This save is incompatible or damaged.');
      let campaign;
      try { campaign = CampaignClass.fromJSON(data, JSON.stringify(payload)); }
      catch (_) { throw new Error('This save is incompatible or damaged.'); }
      if (!this.save(campaign, storage)) throw new Error('Browser storage is unavailable or full.');
      return campaign;
    },
    download(campaign) {
      const text = this.exportText(campaign);
      if (!root.Blob || !root.URL || !root.document) throw new Error('Save export is not supported in this browser.');
      const blob = new Blob([text], { type: 'application/json' });
      const url = root.URL.createObjectURL(blob);
      const link = root.document.createElement('a');
      link.href = url;
      link.download = `conquest-of-bharat-turn-${campaign.turn || 1}.json`;
      root.document.body.appendChild(link); link.click(); link.remove(); root.URL.revokeObjectURL(url);
      return true;
    },
  };
  root.SaveManager = SaveManager;
  if (typeof module !== 'undefined' && module.exports) module.exports = SaveManager;
})(typeof globalThis !== 'undefined' ? globalThis : window);
