-- Vitrin oynatıcı kontrolleri: Vitrin'in renkleri ve yazı tipiyle kontrol çubuğu,
-- "İntroyu atla" / "Jeneriği atla" / "Sonraki bölüm" düğmeleri, altyazı ve ses menüleri.
-- mpv'nin kendi kontrol çubuğu (osc) kapalıdır; bu betik onun yerini alır.
-- Vitrin'den gelen mesajlar:  vitrin-info <json>  (başlık, alt başlık, dizi mi, sonraki var mı)
--                             vitrin-skip <json>  ([{type="op"|"ed"|"recap", s=…, e=…}])
local mp = require 'mp'
local utils = require 'mp.utils'
local has_input, input = pcall(require, 'mp.input')

local ov = mp.create_osd_overlay('ass-events')
local W, H = 1280, 720
local st = { last = 0, mx = -1, my = -1, drag = false, hits = {}, hover = nil, shown = false,
             info = { title = '', sub = '', series = false, next = false }, ext = {}, enter = false, full = true }

-- renkler (ASS: &HBBGGRR&)
local function col(hex) return string.format('&H%s%s%s&', hex:sub(5, 6), hex:sub(3, 4), hex:sub(1, 2)) end
local ACC, ACC2, WHITE, TX2, TX3, DARK = col('e8b84a'), col('ff5e6c'), col('ffffff'), col('a6a6b5'), col('6d6d7c'), col('0b0b10')
local FONT = 'Segoe UI'

local function now() return mp.get_time() end
local function fmt(t)
    if not t or t < 0 then t = 0 end
    t = math.floor(t)
    local h, m, s = math.floor(t / 3600), math.floor(t % 3600 / 60), t % 60
    if h > 0 then return string.format('%d:%02d:%02d', h, m, s) end
    return string.format('%d:%02d', m, s)
end

-- çizim yardımcıları
local function rr(x, y, w, h, r)
    r = math.max(0, math.min(r, h / 2, w / 2))
    local x2, y2 = x + w, y + h
    return string.format('m %.1f %.1f l %.1f %.1f b %.1f %.1f %.1f %.1f %.1f %.1f l %.1f %.1f b %.1f %.1f %.1f %.1f %.1f %.1f l %.1f %.1f b %.1f %.1f %.1f %.1f %.1f %.1f l %.1f %.1f b %.1f %.1f %.1f %.1f %.1f %.1f',
        x + r, y, x2 - r, y, x2, y, x2, y, x2, y + r, x2, y2 - r, x2, y2, x2, y2, x2 - r, y2, x + r, y2, x, y2, x, y2, x, y2 - r, x, y + r, x, y, x, y, x + r, y)
end
local function shape(path, c, alpha)
    return string.format('{\\an7\\pos(0,0)\\bord0\\shad0\\1c%s\\1a&H%02X&\\p1}%s{\\p0}', c, alpha or 0, path)
end
local function text(x, y, an, size, c, s, bold, alpha)
    return string.format('{\\an%d\\pos(%.1f,%.1f)\\fn%s\\fs%d\\b%d\\bord0\\shad1\\4c&H000000&\\4a&H90&\\1c%s\\1a&H%02X&}%s',
        an, x, y, FONT, size, bold and 1 or 0, c, alpha or 0, (s or ''):gsub('[{}\\]', ''))
end
local function ulen(s) local _, n = s:gsub('[^\128-\191]', ''); return n end   -- UTF-8 harf sayısı (ı, ş, ü…)
local function tw(s, size) return ulen(s) * size * 0.55 end

-- ikonlar (yazı tipine bağlı kalmasın diye vektör)
local function icon_play(cx, cy, s) return string.format('m %.1f %.1f l %.1f %.1f l %.1f %.1f', cx - s * .38, cy - s * .5, cx + s * .5, cy, cx - s * .38, cy + s * .5) end
local function icon_pause(cx, cy, s) return rr(cx - s * .42, cy - s * .5, s * .3, s, 2) .. ' ' .. rr(cx + s * .12, cy - s * .5, s * .3, s, 2) end
local function icon_full(cx, cy, s, on)
    local a, b, t = s * .55, s * .5, s * .14
    if on then a = s * .4 end
    -- dört köşe
    local p = {}
    for _, sx in ipairs({ -1, 1 }) do for _, sy in ipairs({ -1, 1 }) do
        local x, y = cx + sx * b, cy + sy * b
        p[#p + 1] = string.format('m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f',
            x, y, x - sx * a * .9, y, x - sx * a * .9, y - sy * t, x - sx * t, y - sy * t, x - sx * t, y - sy * a * .9, x, y - sy * a * .9)
    end end
    return table.concat(p, ' ')
end
local function icon_vol(cx, cy, s, muted)
    local p = string.format('m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f', cx - s * .5, cy - s * .2, cx - s * .25, cy - s * .2, cx + s * .05, cy - s * .5,
        cx + s * .05, cy + s * .5, cx - s * .25, cy + s * .2, cx - s * .5, cy + s * .2)
    if not muted then p = p .. ' ' .. rr(cx + s * .2, cy - s * .22, s * .1, s * .44, 1) .. ' ' .. rr(cx + s * .38, cy - s * .38, s * .1, s * .76, 1) end
    return p
end

-- atlanabilir bölümler: dosyanın bölüm işaretleri + Vitrin'in gönderdikleri (AniSkip)
local SKIP_RE = { { 'op', { 'intro', 'opening', '^op$', '^op ', ' op$', 'giriş', 'jenerik başı' } }, { 'recap', { 'recap', 'previously', 'özet' } },
                  { 'ed', { 'credits', 'ending', '^ed$', '^ed ', ' ed$', 'outro', 'end credits', 'jenerik' } } }
local function chapter_skips()
    local out, ch = {}, mp.get_property_native('chapter-list') or {}
    local dur = mp.get_property_number('duration', 0)
    for i, c in ipairs(ch) do
        local t, found = (c.title or ''):lower(), nil
        for _, k in ipairs(SKIP_RE) do
            for _, pat in ipairs(k[2]) do
                if not found and t:find(pat) then found = k[1] end
            end
        end
        if found then out[#out + 1] = { type = found, s = c.time, e = (ch[i + 1] and ch[i + 1].time) or dur } end
    end
    return out
end
local function current_skip(t, dur)
    if not t then return nil end
    for _, list in ipairs({ st.ext, chapter_skips() }) do
        for _, k in ipairs(list) do
            if t >= k.s and t < k.e - 1 then return k end
        end
    end
    -- jenerik bilgisi yoksa: dizinin son 40 saniyesinde "Sonraki bölüm"
    if st.info.series and st.info.next and dur and dur > 600 and dur - t < 40 then return { type = 'tail', s = dur - 40, e = dur } end
    return nil
end
local function skip_label(k)
    if k.type == 'op' then return 'İntroyu atla' end
    if k.type == 'recap' then return 'Özeti atla' end
    if st.info.series and st.info.next then return 'Sonraki bölüm' end
    return 'Jeneriği atla'
end
local function do_skip(k)
    if (k.type == 'ed' or k.type == 'tail') and st.info.series and st.info.next then
        mp.commandv('script-message', 'vitrin-next')
    else
        mp.commandv('seek', tostring(k.e), 'absolute+exact')
        mp.osd_message('')
    end
end

-- menüler (mp.input.select: mpv 0.39+)
local LANG = { tur = 'Türkçe', tr = 'Türkçe', eng = 'İngilizce', en = 'İngilizce', ger = 'Almanca', deu = 'Almanca', de = 'Almanca', fre = 'Fransızca', fra = 'Fransızca', fr = 'Fransızca',
               spa = 'İspanyolca', es = 'İspanyolca', ita = 'İtalyanca', it = 'İtalyanca', jpn = 'Japonca', ja = 'Japonca', kor = 'Korece', ko = 'Korece', rus = 'Rusça', ru = 'Rusça',
               ara = 'Arapça', ar = 'Arapça', aze = 'Azerbaycanca', az = 'Azerbaycanca', por = 'Portekizce', pt = 'Portekizce', chi = 'Çince', zho = 'Çince', zh = 'Çince' }
local function track_menu(kind)
    if not has_input or not input.select then return mp.osd_message('Menü için daha yeni bir mpv gerekiyor', 3) end
    local tracks, items, ids, cur = mp.get_property_native('track-list') or {}, {}, {}, 1
    if kind == 'sub' then items[1] = 'Kapalı'; ids[1] = 'no' end
    for _, t in ipairs(tracks) do
        if t.type == kind then
            local name = LANG[(t.lang or ''):lower()] or (t.lang and t.lang:upper()) or 'Bilinmeyen'
            local extra = {}
            if t.title and t.title ~= '' then extra[#extra + 1] = t.title end
            if t.external then extra[#extra + 1] = 'eklenti' end
            if kind == 'audio' and t['demux-channel-count'] then extra[#extra + 1] = t['demux-channel-count'] .. ' kanal' end
            if t.codec then extra[#extra + 1] = t.codec end
            items[#items + 1] = name .. (#extra > 0 and ('  ·  ' .. table.concat(extra, ' · ')) or '')
            ids[#ids + 1] = t.id
            if t.selected then cur = #items end
        end
    end
    if #ids == 0 or (kind == 'sub' and #ids == 1) then return mp.osd_message(kind == 'sub' and 'Altyazı yok' or 'Başka ses yok', 2) end
    input.select({ prompt = kind == 'sub' and 'Altyazı:' or 'Ses:', items = items, default_item = cur,
        submit = function(i) mp.set_property(kind == 'sub' and 'sid' or 'aid', tostring(ids[i])) end })
end

-- çizim
local function hit(name, x, y, w, h, fn) st.hits[#st.hits + 1] = { name = name, x = x, y = y, w = w, h = h, fn = fn } end
local function over(x, y, w, h) return st.mx >= x and st.mx <= x + w and st.my >= y and st.my <= y + h end

local SC = 1
local kf, kfT = nil, 0   -- kumandayla seçili düğme (TV)
local render
local function render_()
    local pw, ph = mp.get_osd_size()
    if not pw or pw <= 0 then return end
    SC = math.max(0.7, math.min(3, ph / 1080))   -- 4K ekranda da aynı boyut
    W, H = pw / SC, ph / SC
    local t = mp.get_property_number('time-pos')
    local dur = mp.get_property_number('duration', 0)
    local paused = mp.get_property_bool('pause', false)
    local idle = mp.get_property_bool('idle-active', false)
    local controls = not idle and (kf ~= nil or st.drag or paused or now() - st.last < 2.6 or (st.my >= 0 and st.my > H - 150))
    local sk = not idle and current_skip(t, dur) or nil
    st.hits = {}
    local ev = {}

    if controls then
        -- karartma (alt ve üst)
        for i = 0, 9 do
            local y = H - 210 + i * 21
            ev[#ev + 1] = shape(string.format('m 0 %d l %d %d l %d %d l 0 %d', y, W, y, W, y + 21, y + 21), DARK, 255 - math.floor((i + 1) * 20))
        end
        for i = 0, 5 do
            local y = i * 20
            ev[#ev + 1] = shape(string.format('m 0 %d l %d %d l %d %d l 0 %d', y, W, y, W, y + 20, y + 20), DARK, 110 + i * 24)
        end
        -- başlık
        ev[#ev + 1] = text(40, 26, 7, 30, WHITE, st.info.title ~= '' and st.info.title or mp.get_property('media-title', ''), true)
        if st.info.sub ~= '' then ev[#ev + 1] = text(40, 66, 7, 20, TX2, st.info.sub) end

        -- ilerleme çubuğu
        local bx, bw, by = 40, W - 80, H - 100
        local hov = over(bx - 6, by - 14, bw + 12, 28) or st.drag
        local bh = hov and 8 or 5
        ev[#ev + 1] = shape(rr(bx, by - bh / 2, bw, bh, bh / 2), WHITE, 0xC0)
        if dur > 0 then
            local cache = mp.get_property_number('demuxer-cache-time')
            if cache and t then ev[#ev + 1] = shape(rr(bx, by - bh / 2, bw * math.min(1, cache / dur), bh, bh / 2), WHITE, 0x90) end
            -- bölüm işaretleri
            for _, c in ipairs(mp.get_property_native('chapter-list') or {}) do
                if c.time > 1 then local x = bx + bw * c.time / dur; ev[#ev + 1] = shape(string.format('m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f', x - 1, by - bh / 2, x + 1, by - bh / 2, x + 1, by + bh / 2, x - 1, by + bh / 2), DARK, 0x40) end
            end
            local p = math.max(0, math.min(1, (t or 0) / dur))
            ev[#ev + 1] = shape(rr(bx, by - bh / 2, math.max(bh, bw * p), bh, bh / 2), ACC2, 0)
            if hov then
                ev[#ev + 1] = shape(rr(bx + bw * p - 8, by - 8, 16, 16, 8), WHITE, 0)
                local hx = math.max(bx, math.min(bx + bw, st.mx))
                local ht = fmt((hx - bx) / bw * dur)
                local w = tw(ht, 18) + 18
                ev[#ev + 1] = shape(rr(hx - w / 2, by - 44, w, 28, 8), DARK, 0x30)
                ev[#ev + 1] = text(hx, by - 30, 5, 18, WHITE, ht, true)
            end
            ev[#ev + 1] = text(bx, by + 22, 4, 18, WHITE, fmt(t), true)
            ev[#ev + 1] = text(bx + bw, by + 22, 6, 18, TX2, '-' .. fmt(dur - (t or 0)))
        else
            ev[#ev + 1] = text(bx, by + 22, 4, 18, ACC2, '● CANLI', true)
        end
        hit('seek', bx - 6, by - 14, bw + 12, 28)

        -- düğmeler
        local cy = H - 44
        local x = 40
        local function ibtn(name, path_fn, fn)
            local s = 26
            local h = over(x - 8, cy - 22, s + 16, 44)
            if h then ev[#ev + 1] = shape(rr(x - 8, cy - 22, s + 16, 44, 12), WHITE, 0xD8) end
            ev[#ev + 1] = shape(path_fn(x + s / 2, cy, s), WHITE, 0)
            hit(name, x - 8, cy - 22, s + 16, 44, fn)
            x = x + s + 28
        end
        local function pill(name, label, fn, accent, right)
            local w = tw(label, 19) + 32
            local px = right and (x - w) or x
            local h = over(px, cy - 19, w, 38)
            ev[#ev + 1] = shape(rr(px, cy - 19, w, 38, 19), accent and ACC or WHITE, accent and (h and 0 or 0x10) or (h and 0xC8 or 0xE4))
            ev[#ev + 1] = text(px + w / 2, cy, 5, 19, accent and DARK or WHITE, label, true)
            hit(name, px, cy - 19, w, 38, fn)
            if right then x = px - 10 else x = px + w + 10 end
        end
        ibtn('play', paused and icon_play or icon_pause, function() mp.commandv('cycle', 'pause') end)
        pill('b10', '−10', function() mp.commandv('seek', '-10') end)
        pill('f10', '+10', function() mp.commandv('seek', '10') end)
        x = x + 8
        local vol, muted = mp.get_property_number('volume', 100), mp.get_property_bool('mute', false)
        ibtn('vol', function(cx, cyy, s) return icon_vol(cx, cyy, s, muted) end, function() mp.commandv('cycle', 'mute') end)
        ev[#ev + 1] = text(x - 18, cy, 4, 18, TX2, muted and 'sessiz' or string.format('%%%d', vol))

        -- sağ taraf (sağdan sola)
        x = W - 40
        local full = st.full
        local s = 26
        local fx = x - s
        local fh = over(fx - 8, cy - 22, s + 16, 44)
        if fh then ev[#ev + 1] = shape(rr(fx - 8, cy - 22, s + 16, 44, 12), WHITE, 0xD8) end
        ev[#ev + 1] = shape(icon_full(fx + s / 2, cy, s * 1.05, full), WHITE, 0)
        hit('full', fx - 8, cy - 22, s + 16, 44, function() mp.commandv('script-message', 'vitrin-fullscreen') end)
        x = fx - 22
        if st.info.series and st.info.next then pill('next', 'Sonraki ›', function() mp.commandv('script-message', 'vitrin-next') end, true, true) end
        if st.info.series then pill('eps', 'Bölümler', function() mp.commandv('script-message', 'vitrin-episodes') end, false, true) end
        if st.info.sources then pill('src', 'Kaynaklar', function() mp.commandv('script-message', 'vitrin-sources') end, false, true) end
        if st.info.cast then pill('cast', 'TV’ye gönder', function() mp.commandv('script-message', 'vitrin-cast') end, false, true) end
        pill('aud', 'Ses', function() track_menu('audio') end, false, true)
        pill('sub', 'Altyazı', function() track_menu('sub') end, false, true)
        -- kumanda seçimi: düğmenin çevresinde çerçeve
        if kf then for _, h in ipairs(st.hits) do if h.name == kf then
            ev[#ev + 1] = shape(rr(h.x - 4, h.y - 4, h.w + 8, h.h + 8, 16) .. ' ' .. rr(h.x - 1, h.y - 1, h.w + 2, h.h + 2, 13), ACC, 0)
        end end end
    end

    -- yükleniyor
    if not idle and mp.get_property_bool('paused-for-cache', false) then
        local pct = mp.get_property_number('cache-buffering-state', 0)
        ev[#ev + 1] = shape(rr(W / 2 - 110, H / 2 - 26, 220, 52, 26), DARK, 0x40)
        ev[#ev + 1] = text(W / 2, H / 2, 5, 22, WHITE, string.format('Yükleniyor  %%%d', pct), true)
    end

    -- atlama düğmesi: kontroller gizliyken de görünür
    if sk then
        local label = skip_label(sk) .. '  ›'
        local w, h = tw(label, 22) + 44, 50
        local x, y = W - 40 - w, H - (controls and 176 or 96)
        local hv = over(x, y, w, h)
        ev[#ev + 1] = shape(rr(x, y, w, h, 14), hv and ACC or DARK, hv and 0 or 0x30)
        ev[#ev + 1] = shape(rr(x, y, w, h, 14) .. ' ' .. rr(x + 2, y + 2, w - 4, h - 4, 12), ACC, 0)   -- çerçeve
        ev[#ev + 1] = text(x + w / 2, y + h / 2, 5, 22, hv and DARK or WHITE, label, true)
        hit('skip', x, y, w, h, function() do_skip(sk) end)
        if not st.enter then
            st.enter = true
            mp.add_forced_key_binding('ENTER', 'vitrin_skip_enter', function() local k = current_skip(mp.get_property_number('time-pos'), mp.get_property_number('duration', 0)); if k then do_skip(k) end end)
        end
    elseif st.enter then
        st.enter = false
        mp.remove_key_binding('vitrin_skip_enter')
    end

    local data = table.concat(ev, '\n')
    if data ~= st.prev then
        ov.res_x, ov.res_y = W, H
        ov.data = data
        ov:update()
        st.prev = data
    end
    st.shown = controls
end

render = render_

-- kumanda (TV): Aşağı alt çubuğa iner, Sağ/Sol düğmeler arasında gezer, OK seçer, Yukarı ya da Geri çıkar
local KF_KEYS = { 'LEFT', 'RIGHT', 'ENTER', 'KP_ENTER', 'UP', 'DOWN', 'ESC', 'BS', 'GO_BACK' }
local STAY = { play = true, b10 = true, f10 = true, vol = true }
local function kbtns()
    local b = {}
    for _, h in ipairs(st.hits) do if h.fn and h.name ~= 'seek' and h.name ~= 'skip' then b[#b + 1] = h end end
    table.sort(b, function(a, c) return a.x < c.x end)
    return b
end
local function kf_end()
    if not kf then return end
    kf = nil; mp.set_property('user-data/vitrin/kf', '')
    for _, k in ipairs(KF_KEYS) do mp.remove_key_binding('vkf_' .. k) end
    st.last = now(); render()
end
local function kf_move(d)
    local b = kbtns(); if #b == 0 then return end
    local i = 1
    for j, h in ipairs(b) do if h.name == kf then i = j end end
    kf = b[math.max(1, math.min(#b, i + d))].name
    kfT = now(); st.last = now(); mp.set_property('user-data/vitrin/kf', kf); render()
end
local function kf_go()
    for _, h in ipairs(kbtns()) do if h.name == kf then
        if not STAY[h.name] then st.ret = h.name; st.retT = now(); kf_end() end   -- menü açılınca tuşlar menüye gitsin; kapanınca çubuğa dönülür
        h.fn(); kfT = now(); st.last = now(); render(); return
    end end
end
local function kf_start(want)
    st.last = now(); kf = ''; render()
    local b = kbtns(); if #b == 0 then kf = nil; return end
    kf = want or 'sub'; local has = false
    for _, h in ipairs(b) do if h.name == kf then has = true end end
    if not has then kf = b[1].name end
    kfT = now()
    local function bind(k, fn, rep) mp.add_forced_key_binding(k, 'vkf_' .. k, fn, rep and { repeatable = true } or nil) end
    bind('LEFT', function() kf_move(-1) end, true)
    bind('RIGHT', function() kf_move(1) end, true)
    bind('ENTER', kf_go); bind('KP_ENTER', kf_go)
    bind('DOWN', function() kfT = now(); st.last = now(); render() end)
    for _, k in ipairs({ 'UP', 'ESC', 'BS', 'GO_BACK' }) do bind(k, kf_end) end
    mp.set_property('user-data/vitrin/kf', kf)
    render()
end
mp.register_script_message('vitrin-tv', function()
    if st.tv then return end
    st.tv = true
    mp.add_forced_key_binding('DOWN', 'vitrin_tv_down', function() if not kf then kf_start() end end)
    -- Geri: menü açıksa menüyü kapatır (filmden çıkmaz), çubuktaysa çubuktan çıkar, ikisi de değilse oynatıcıyı kapatır
    mp.add_forced_key_binding('GO_BACK', 'vitrin_tv_back', function()
        if mp.get_property_native('user-data/mpv/console/open') then mp.commandv('script-message-to', 'console', 'disable'); return end
        if kf then return kf_end() end
        mp.command('quit')
    end)
end)
-- menü (altyazı, ses, kaynak, bölüm) kapanınca kumanda alt çubuğa, aynı düğmeye döner
mp.observe_property('user-data/mpv/console/open', 'native', function(_, open)
    if open then st.menu = true; return end
    if st.menu and st.ret and st.tv and now() - (st.retT or 0) < 120 then local r = st.ret; st.ret = nil; st.menu = false; kf_start(r) end
    st.menu = false
end)
mp.add_periodic_timer(1, function() if kf and now() - kfT > 10 then kf_end() end end)   -- 10 sn dokunulmazsa çubuk kapanır

-- fare
local function seek_at(x, exact)
    local dur = mp.get_property_number('duration', 0)
    if dur <= 0 then return end
    local bx, bw = 40, W - 80
    local p = math.max(0, math.min(1, (x - bx) / bw))
    mp.commandv('seek', tostring(p * 100), exact and 'absolute-percent+exact' or 'absolute-percent+keyframes')
end
mp.observe_property('mouse-pos', 'native', function(_, m)
    if not m then return end
    if m.x ~= st.mx or m.y ~= st.my then st.last = now() end
    st.mx, st.my = m.hover == false and -1 or m.x / SC, m.hover == false and -1 or m.y / SC
    if st.drag then seek_at(st.mx, false) end
    render()
end)
local down_on = nil
mp.add_forced_key_binding('MBTN_LEFT', 'vitrin_click', function(e)
    st.last = now()
    if e.event == 'down' then
        down_on = nil
        for i = #st.hits, 1, -1 do
            local h = st.hits[i]
            if st.mx >= h.x and st.mx <= h.x + h.w and st.my >= h.y and st.my <= h.y + h.h then down_on = h; break end
        end
        if down_on and down_on.name == 'seek' then st.drag = true; seek_at(st.mx, false) end
    elseif e.event == 'up' then
        if st.drag then st.drag = false; seek_at(st.mx, true)
        elseif down_on and down_on.fn then down_on.fn()
        elseif not down_on then mp.commandv('cycle', 'pause') end   -- videonun üstüne tıklama: duraklat / devam
        down_on = nil
    end
    render()
end, { complex = true })
mp.add_key_binding('MOUSE_LEAVE', 'vitrin_leave', function() st.mx, st.my = -1, -1; render() end)

-- Vitrin'den
mp.register_script_message('vitrin-info', function(json)
    local j = utils.parse_json(json or '{}') or {}
    if j.reset ~= false then st.ext = {} end   -- yeni dosya: önceki bölümün intro aralıkları gitsin
    st.info = { title = j.title or '', sub = j.sub or '', series = j.series and true or false, next = j.next and true or false, sources = j.sources and true or false, cast = j.cast ~= false }
    render()
end)
mp.register_script_message('vitrin-skip', function(json)
    local j = utils.parse_json(json or '[]') or {}
    st.ext = {}
    for _, k in ipairs(j) do if k.s and k.e then st.ext[#st.ext + 1] = { type = k.type or 'op', s = tonumber(k.s), e = tonumber(k.e) } end end
    render()
end)
mp.register_script_message('vitrin-fullstate', function(v) st.full = v == 'yes'; render() end)
mp.register_event('start-file', function() st.last = now() end)

for _, p in ipairs({ 'pause', 'idle-active', 'mute', 'volume', 'chapter-list', 'track-list', 'paused-for-cache', 'osd-dimensions' }) do
    mp.observe_property(p, 'native', function() st.last = (p == 'pause') and now() or st.last; render() end)
end
mp.add_periodic_timer(0.25, render)
