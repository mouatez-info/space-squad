const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const tasks = ['مسح البطاقة','توصيل الأسلاك','اضبط التردد','رتّب المحرك','نظّف فلتر الأكسجين','المسح الطبي','حدّد المسار','أفرغ النفايات'];
const players = new Map();
let meeting = null;
const html = fs.readFileSync(path.join(__dirname, 'index.html'));
function activePlayers() {
    const cutoff = Date.now() - 60000;
    for (const [id, p] of players) if (p.seen < cutoff) players.delete(id);
    return [...players.values()];
}
function publicState() {
    return {
        players: activePlayers().map(({ publicId, name }) => ({ id: publicId, name })),
        meeting: meeting && meeting.until > Date.now() ? { id: meeting.id, until: meeting.until } : null
    };
}
function reply(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
function logEvent(tag, payload) {
    console.log(`[SPACE-SQUAD] [${tag}]`, JSON.stringify(payload));
}
const server = http.createServer(async (req, res) => {
    const route = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && route === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
    }
    if (req.method === 'GET' && route === '/api/state') return reply(res, 200, publicState());
    if (req.method !== 'POST') return reply(res, 404, { error: 'غير موجود' });
    let body = '';
    for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return reply(res, 413, { error: 'الطلب طويل' });
    }
    let data;
    try { data = JSON.parse(body); } catch { return reply(res, 400, { error: 'طلب غير صالح' }); }
    if (route === '/api/join') {
        const name = String(data.name || '').trim().slice(0, 24);
        if (!name) return reply(res, 400, { error: 'اكتب اسمك أولًا' });
        activePlayers();
        const id = randomUUID();
        const publicId = randomUUID();
        players.set(id, { id, publicId, name, task: '', done: false, seen: Date.now() });
        logEvent('JOIN', { time: new Date().toISOString(), player: name, activeCount: players.size });
        return reply(res, 200, { id, publicId });
    }
    const player = players.get(data.id);
    if (!player) return reply(res, 400, { error: 'انتهت الجلسة. أعد تحميل الصفحة للدخول.' });
    player.seen = Date.now();
    if (route === '/api/task') {
        if (!tasks.includes(data.task)) return reply(res, 400, { error: 'مهمة غير معروفة' });
        const changed = player.task !== data.task || player.done !== Boolean(data.done);
        player.task = data.task;
        player.done = Boolean(data.done);
        if (changed) logEvent('TASK', {
            time: new Date().toISOString(),
            player: player.name,
            task: player.task,
            status: player.done ? 'done' : 'selected'
        });
    } else if (route === '/api/meeting') {
        if (!meeting || meeting.until <= Date.now()) {
            meeting = { id: randomUUID(), until: Date.now() + 120000, votes: new Set() };
            logEvent('MEETING', { time: new Date().toISOString(), meetingId: meeting.id, by: player.name });
        }
    } else if (route === '/api/vote') {
        if (!meeting || meeting.until <= Date.now() || data.meeting !== meeting.id) return reply(res, 400, { error: 'انتهى الاجتماع' });
        if (meeting.votes.has(player.id)) return reply(res, 400, { error: 'صوّتّ بالفعل' });
        const target = data.target === 'skip' ? 'تخطي' : activePlayers().find(p => p.publicId === data.target)?.name;
        if (!target) return reply(res, 400, { error: 'اللاعب غير موجود' });
        meeting.votes.add(player.id);
        logEvent('VOTE', { time: new Date().toISOString(), meetingId: meeting.id, player: player.name, target });
    } else if (route === '/api/heartbeat') {
        return reply(res, 200, { ok: true, publicId: player.publicId });
    } else return reply(res, 404, { error: 'غير موجود' });
    return reply(res, 200, { ok: true });
});
server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Space Squad is running'));
