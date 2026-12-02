-- Vitrin oynatıcısı: oynatıcı içinden kaynak ve bölüm seçimi.
-- Vitrin listeyi "vitrin-menu" mesajıyla gönderir; seçilen satır "vitrin-pick" ile geri döner.
-- mpv 0.39+ (mp.input.select) gerekir.
local utils = require 'mp.utils'
local ok, input = pcall(require, 'mp.input')

mp.register_script_message('vitrin-menu', function(kind, json)
    local items = utils.parse_json(json or '[]') or {}
    if #items == 0 then
        mp.osd_message(kind == 'sources' and 'Kaynak bulunamadı' or kind == 'cast' and 'Televizyon bulunamadı' or 'Bölüm listesi yok', 3)
        return
    end
    if not ok or not input.select then
        mp.osd_message('Menü için daha yeni bir mpv gerekiyor', 4)
        return
    end
    input.select({
        prompt = kind == 'sources' and 'Kaynak seç:' or kind == 'cast' and 'Televizyona gönder:' or 'Bölüm seç:',
        items = items,
        submit = function(i) mp.commandv('script-message', 'vitrin-pick', kind, tostring(i)) end,
    })
end)
