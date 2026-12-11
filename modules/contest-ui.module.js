/* ========================================
   CONTEST UI
   The panel for entering a day and reading the standings.

   Renders itself into an empty <section> rather than shipping its markup in
   index.html, which keeps the shell small and means the whole feature is three
   files: this, contest.module.js, and one store. It lifts out cleanly when the
   month is over.
   ======================================== */

(function () {
    'use strict';

    let rendered = false;
    // The month currently on screen, held in memory only for the life of the
    // page. Nothing is written to this browser: the numbers live in R2 and are
    // read when the panel opens.
    let loadedMonth = null;
    let loadedData = { days: {} };
    let busy = false;

    // Who has been drawn this sitting. Each click draws the next prize and
    // nobody already called comes up again. Clears when the month changes,
    // on Start the draw over, or when the page reloads. Anyone struck off
    // with the x (not here, or doesn't qualify) stays in drawn, so they stay
    // out of the bowl, and is also listed in struck.
    let drawn = [];
    let struck = [];

    function esc(text) {
        const fn = window.DevCoachModules?.sharedUtils?.escapeHtml;
        return typeof fn === 'function' ? fn(String(text ?? '')) : String(text ?? '');
    }

    function contest() {
        return window.DevCoachModules?.contest;
    }

    // ============================================
    // STORAGE: Cloudflare, and only Cloudflare
    // ============================================
    // There is no browser copy. The panel fetches the month when it opens and
    // writes it back when a day is saved, so the numbers exist in exactly one
    // place and it does not matter which computer typed them.

    function monthKeyFor(dateIso) {
        return String(dateIso || '').slice(0, 7);
    }

    async function callWorker(body) {
        const repoSync = window.DevCoachModules?.repoSync;
        const config = repoSync?.loadCallListeningSyncConfig?.();
        const endpoint = config?.endpoint;
        if (!endpoint) throw new Error('No sync endpoint is configured.');
        const headers = { 'Content-Type': 'application/json' };
        if (config?.sharedSecret) headers['x-sync-secret'] = config.sharedSecret;
        const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.ok) throw new Error(data?.error || `The service returned HTTP ${response.status}.`);
        return data;
    }

    async function fetchMonth(monthKey) {
        const data = await callWorker({ mode: 'contestGet', month: monthKey });
        loadedMonth = monthKey;
        loadedData = (data.data && typeof data.data === 'object') ? data.data : { days: {} };
        if (!loadedData.days) loadedData.days = {};

        // Someone who moved departments earns nothing from the day they left
        // (window.isDepartedOn, script.js). The cleaned month is saved straight
        // back, so the /raffle page, which reads the saved month and has no
        // roster, agrees. Awaited, so it cannot land after a save of a day.
        const departed = typeof window.isDepartedOn === 'function' ? window.isDepartedOn : null;
        const cleaned = departed && contest()?.withoutRows ? contest().withoutRows(loadedData, departed) : null;
        if (cleaned && cleaned.removed) {
            loadedData = cleaned.month;
            try { await pushMonth(monthKey, loadedData); }
            catch (error) { console.warn('[contest] Could not save the month without departed rows:', error?.message || error); }
        }
        return loadedData;
    }

    async function pushMonth(monthKey, data) {
        return callWorker({ mode: 'contestSave', month: monthKey, data });
    }

    /** What is on screen. Never a source of truth, only what was last fetched. */
    function currentMonthData() {
        return loadedData;
    }

    // ============================================
    // ROSTER
    // ============================================

    function teams() {
        const roster = window.SUPERVISOR_ROSTER;
        return Array.isArray(roster) ? roster : [];
    }

    // Inactive associates (no numbers in 30 days, not reinstated) are left
    // off the grid: someone on leave cannot earn entries, and a row nobody
    // fills in is only something to scroll past.
    function activeOnly(names) {
        const activity = window.DevCoachModules?.associateActivity;
        if (!activity || typeof activity.isInactive !== 'function') return names;
        return names.filter((name) => !activity.isInactive(name));
    }

    function namesForTeam(supervisor) {
        if (supervisor === '__all__') {
            return activeOnly(teams().reduce((all, team) => all.concat(team.agents || []), [])).sort();
        }
        const team = teams().find((t) => t.supervisor === supervisor);
        return activeOnly((team?.agents || []).slice()).sort();
    }

    function selectedTeam() {
        return document.getElementById('contestTeam')?.value || 'Scott';
    }

    // ============================================
    // RENDER
    // ============================================

    function panelHtml() {
        const teamOptions = teams().map((t) =>
            `<option value="${esc(t.supervisor)}"${t.supervisor === 'Scott' ? ' selected' : ''}>${esc(t.supervisor)}</option>`
        ).join('');

        return `
            <h2>Contest</h2>
            <p style="color: var(--text-secondary);">Entries are worked out from the days you enter, so correcting a day fixes it rather than awarding twice.</p>

            <div style="margin-bottom: 20px; padding: 14px 20px; background: var(--bg-surface-raised); border-radius: 8px; border: 1px solid var(--border); display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
                <label for="contestDate" style="font-weight: bold; color: var(--text-primary);">Date</label>
                <input type="date" id="contestDate" style="padding: 8px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-surface); color: var(--text-primary);">
                <label for="contestTeam" style="font-weight: bold; color: var(--text-primary);">Team</label>
                <select id="contestTeam" style="padding: 8px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-surface); color: var(--text-primary);">
                    ${teamOptions}<option value="__all__">Everyone</option>
                </select>
                <button type="button" id="contestImportBtn" class="btn-primary">Pull from uploads</button>
                <button type="button" id="contestTraceBtn" class="btn-secondary">Where surveys came from</button>
                <button type="button" id="contestClearBtn" class="btn-danger">Start the month over</button>
            </div>
            <div id="contestTrace" style="display: none; margin-bottom: 20px; padding: 14px 20px; background: var(--bg-surface-raised); border-radius: 8px; border: 1px solid var(--border);">
                <div style="display: flex; gap: 10px; align-items: center; margin-bottom: 10px;">
                    <strong style="color: var(--text-primary);">Where surveys came from</strong>
                    <button type="button" id="contestTraceCopyBtn" class="btn-secondary">Copy</button>
                </div>
                <div id="contestTraceBody" style="white-space: pre-wrap; font-family: monospace; font-size: 0.85em; color: var(--text-primary); max-height: 480px; overflow-y: auto;"></div>
            </div>

            <div style="margin-bottom: 20px; padding: 20px; background: var(--bg-surface); border-radius: 8px; border: 1px solid var(--border);">
                <h3 style="margin-top: 0;">Standings</h3>
                <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px;">
                    <button type="button" id="contestCopyBtn" class="btn-primary">Post to Teams</button>
                    <button type="button" id="contestCopyGraphicBtn" class="btn-secondary">Copy the graphic</button>
                    <button type="button" id="contestDrawBtn" class="btn-secondary">Draw a winner</button>
                    <a id="contestRaffleLink" href="raffle" target="_blank" rel="noopener" class="btn-secondary" style="text-decoration: none; display: inline-flex; align-items: center; padding: 6px 14px; border-radius: var(--radius-md); font-weight: 600;">Open the raffle screen</a>
                </div>
                <div id="contestGraphicStatus" style="margin-bottom: 10px; font-size: 0.85em; color: var(--text-secondary);"></div>
                <div id="contestDrawResult" style="display: none; margin-bottom: 12px; padding: 12px; background: var(--bg-surface-sunken); border: 1px solid var(--border); border-radius: 6px; color: var(--text-primary);"></div>
                <div id="contestCheck" style="display: none; margin-bottom: 12px; padding: 10px 14px; background: var(--bg-surface-sunken); border: 1px solid var(--border); border-radius: 6px; font-size: 0.9em; color: var(--text-primary);"></div>
                <div id="contestStandings"></div>
                <div style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border);">
                    <p style="margin: 0 0 10px 0; color: var(--text-secondary); font-size: 0.9em;">This is the graphic. Post to Teams copies the words that go with it.</p>
                    <div style="overflow-x: auto;"><div id="contestGraphicExport" data-theme="light" style="width: 900px;"></div></div>
                </div>
            </div>
            <div style="margin-bottom: 20px; padding: 20px; background: var(--bg-surface); border-radius: 8px; border: 1px solid var(--border);">
                <h3 style="margin-top: 0;">Gift card awards</h3>
                <p style="margin: 0 0 12px 0; color: var(--text-secondary); font-size: 0.9em;">Twelve $20 cards for the team on screen: 6 Adherence, 2 AHT, 2 Sentiment, 2 Rep Sat (perfect surveys). Each KPI has its own drawing, more tickets mean better odds, and nobody wins twice. Click Pull from uploads first, and upload the month's full weeks and the full month.</p>
                <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px;">
                    <button type="button" id="contestAwardsDrawBtn" class="btn-primary">Draw the winners</button>
                    <button type="button" id="contestAwardsPostBtn" class="btn-secondary">Copy the Teams post</button>
                </div>
                <div id="contestAwardsStatus" style="margin-bottom: 10px; font-size: 0.85em; color: var(--text-secondary);"></div>
                <div id="contestAwardsPools"></div>
                <div id="contestAwardsWinners"></div>
            </div>
            <div style="padding: 20px; background: var(--bg-surface); border-radius: 8px; border: 1px solid var(--border);">
                <h3 style="margin-top: 0;">Enter a day</h3>
                <p style="margin: 0 0 12px 0; color: var(--text-secondary); font-size: 0.9em;">For the date picked above. Anything the upload could not work out on its own gets typed here.</p>
                <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 12px;">
                    <button type="button" id="contestSaveDayBtn" class="btn-primary">Save this day</button>
                </div>
                <div id="contestDayGrid" style="max-height: 420px; overflow-y: auto;"></div>
                <div id="contestDayStatus" style="margin-top: 10px; font-size: 0.85em; color: var(--text-secondary);"></div>
            </div>

        `;
    }

    function renderDayGrid() {
        const host = document.getElementById('contestDayGrid');
        const date = document.getElementById('contestDate')?.value;
        if (!host) return;
        if (!date) { host.innerHTML = '<p style="color: var(--text-secondary);">Pick a date to start.</p>'; return; }

        const day = currentMonthData().days[date] || {};
        const names = namesForTeam(selectedTeam());

        const rows = names.map((name) => {
            const row = day[name] || {};
            const adherence = row.adherence === undefined || row.adherence === null ? '' : row.adherence;
            // A zero somebody typed shows as a zero, so it reads as decided.
            const perfect = row.perfectSurveys || (row.surveysTyped ? 0 : '');
            return `<tr>
                <td style="padding: 6px 8px; color: var(--text-primary);">${esc(name)}</td>
                <td style="padding: 6px 8px;"><input type="number" step="0.1" min="0" max="100" data-contest-adherence="${esc(name)}" value="${esc(adherence)}" placeholder="%" style="width: 90px; padding: 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-surface); color: var(--text-primary);"></td>
                <td style="padding: 6px 8px;"><input type="number" step="1" min="0" data-contest-perfect="${esc(name)}" value="${esc(perfect)}" placeholder="0" style="width: 90px; padding: 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg-surface); color: var(--text-primary);"></td>
            </tr>`;
        }).join('');

        host.innerHTML = `<table style="width: 100%; border-collapse: collapse;">
            <thead><tr>
                <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">Associate</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">Adherence %</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">Perfect surveys</th>
            </tr></thead>
            <tbody>${rows}</tbody>
        </table>`;
    }

    function md(iso) {
        var p = String(iso || '').split('-');
        return Number(p[1]) + '/' + Number(p[2]);
    }

    function mdRange(from, to) {
        return from === to ? md(from) : md(from) + ' to ' + md(to);
    }

    /**
     * Every count on the board, checked against the uploads.
     *
     * Three things can make a count wrong, and each is named here rather than
     * left for somebody to find by hand: the board is behind an upload that
     * came in after the last pull, an upload holds surveys the rates cannot
     * settle, or a survey landed after the last upload that covers its day,
     * which only a fresh upload can show. Read only: nothing is saved.
     */
    function buildCheck() {
        var api = contest();
        if (!api?.buildImportPreview) return null;
        var date = document.getElementById('contestDate')?.value;
        var monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);
        var names = namesForTeam(selectedTeam());
        var month = currentMonthData();
        var preview = api.buildImportPreview(importStores(), { monthKey: monthKey, names: names });
        if (!preview.counts.days) return null;

        // What a pull would change. Uploads win here the way they do when a
        // pull is told to replace, except a count typed in by hand.
        var pulled = api.mergeImportIntoMonth(month, preview, { overwrite: true }).month;
        var byName = function (board) {
            var out = {};
            board.forEach(function (row) { out[row.associate] = row; });
            return out;
        };
        var now = byName(api.buildLeaderboard(month));
        var next = byName(api.buildLeaderboard(pulled));
        var behind = [];
        names.forEach(function (name) {
            var a = now[name] || { perfectSurvey: 0, dailyAdherence: 0 };
            var b = next[name] || { perfectSurvey: 0, dailyAdherence: 0 };
            var bits = [];
            if (a.perfectSurvey !== b.perfectSurvey) bits.push('surveys ' + a.perfectSurvey + ' should be ' + b.perfectSurvey);
            if (a.dailyAdherence !== b.dailyAdherence) bits.push('days ' + a.dailyAdherence + ' should be ' + b.dailyAdherence);
            if (bits.length) behind.push(name + ' (' + bits.join(', ') + ')');
        });

        // Who the uploads cannot vouch for. A day somebody typed a count on
        // is settled: that is what typing it was for.
        var proof = preview.surveyProof || {};
        var typed = function (name, day) {
            var person = (month.days[day] || {})[name];
            return !!(person && person.surveysTyped);
        };
        var proven = 0;
        var open = [];
        names.forEach(function (name) {
            var p = proof[name];
            if (!p || p.proven) { proven += 1; return; }
            var left = (p.open || []).filter(function (o) { return !(o.start === o.end && typed(name, o.start)); });
            if (!left.length && !p.disagree) { proven += 1; return; }
            open.push(name + ': ' + (p.disagree
                ? 'the uploads disagree about which surveys were perfect. Open Where surveys came from.'
                : left.map(function (o) {
                    return o.responses + ' survey' + (o.responses === 1 ? '' : 's')
                        + (o.start === o.end ? ' on ' : ' in ') + mdRange(o.start, o.end);
                }).join(' and ') + ' the rates cannot settle. Type the count in under Enter a day.'));
        });

        var runs = preview.lastRead || [];
        var read = runs.length > 3
            ? runs.slice().sort(function (a, b) { return a.on < b.on ? -1 : 1; })[0]
            : null;
        var fresh = read
            ? 'The stalest look is ' + mdRange(read.from, read.to) + ', last read ' + md(read.on) + '.'
            : 'Surveys last read: ' + runs.map(function (r) { return mdRange(r.from, r.to) + ' on ' + md(r.on); }).join(', ') + '.';

        return {
            behind: behind,
            open: open,
            proven: proven,
            people: names.length,
            fresh: fresh + ' A survey that landed after that is in no upload yet. Upload a fresh month to date to pick it up.'
        };
    }

    function renderCheck() {
        var host = document.getElementById('contestCheck');
        if (!host) return;
        var check = null;
        try { check = buildCheck(); } catch (error) { check = null; }
        if (!check) { host.style.display = 'none'; host.innerHTML = ''; return; }

        // The edge carries the state: red behind, amber open, green all
        // proven, a plain rule for the rest.
        var line = function (color, text) {
            return '<div style="margin: 3px 0; padding-left: 8px; border-left: 3px solid ' + color + ';">' + esc(text) + '</div>';
        };
        var html = '';
        if (check.behind.length) {
            html += line('var(--red)', 'The board is behind the uploads for ' + check.behind.length + ' '
                + (check.behind.length === 1 ? 'person' : 'people') + ': ' + check.behind.join(', ') + '. Click Pull from uploads.');
        }
        check.open.forEach(function (text) { html += line('var(--yellow)', text); });
        var allGood = !check.behind.length && !check.open.length;
        html += line(allGood ? 'var(--green)' : 'var(--border-strong)', (allGood ? 'Every count checked and proven against the uploads: ' : 'Proven against the uploads: ')
            + check.proven + ' of ' + check.people + ' people.');
        html += line('var(--border-strong)', check.fresh);
        host.innerHTML = html;
        host.style.display = 'block';
    }

    function renderStandings() {
        const host = document.getElementById('contestStandings');
        const date = document.getElementById('contestDate')?.value;
        if (!host) return;
        renderCheck();
        renderAwards();

        const monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);
        const board = contest()?.buildLeaderboard(currentMonthData()) || [];

        if (!board.length) {
            host.innerHTML = '<p style="color: var(--text-secondary);">No entries yet. Save a day above and they will appear here.</p>';
            renderGraphic();
            return;
        }

        const pool = board.reduce((sum, row) => sum + row.total, 0);
        const rows = board.map((row, index) => `<tr>
            <td style="padding: 6px 8px; color: var(--text-secondary);">${index + 1}</td>
            <td style="padding: 6px 8px; color: var(--text-primary); font-weight: 600;">${esc(row.associate)}</td>
            <td style="padding: 6px 8px; color: var(--text-primary); font-weight: 700;">${row.total}</td>
            <td style="padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">${row.perfectSurvey} surveys, ${row.dailyAdherence} days, ${row.weeklyAdherence} weeks${row.monthlyAdherence ? ', the month' : ''}</td>
        </tr>`).join('');

        host.innerHTML = `<p style="color: var(--text-secondary);">${pool} entries in the draw for ${esc(monthKey)}.</p>
            <table style="width: 100%; border-collapse: collapse;">
                <thead><tr>
                    <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">#</th>
                    <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">Associate</th>
                    <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">Entries</th>
                    <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-size: 0.85em;">Earned by</th>
                </tr></thead>
                <tbody>${rows}</tbody>
            </table>`;
        renderGraphic();
    }

    // ============================================
    // ACTIONS
    // ============================================

    // Checked before anything is written. The boxes' min and max are only
    // hints: an adherence of 950 (a missed decimal point), a negative or a
    // fractional survey count all saved as typed. And a box holding something
    // that is not a number reads as empty, which on save means "remove this
    // person from the day". Bad boxes are outlined and named.
    function findBadEntries() {
        const problems = [];
        document.querySelectorAll('[data-contest-adherence], [data-contest-perfect]').forEach((box) => {
            box.style.outline = '';
            const who = box.getAttribute('data-contest-adherence') || box.getAttribute('data-contest-perfect');
            const isAdherence = box.hasAttribute('data-contest-adherence');
            let problem = '';
            if (box.validity && box.validity.badInput) {
                problem = 'not a number';
            } else if (box.value !== '') {
                const n = Number(box.value);
                if (isAdherence && !(n >= 0 && n <= 100)) problem = 'adherence must be 0 to 100';
                if (!isAdherence && !(Number.isInteger(n) && n >= 0)) problem = 'surveys must be a whole number';
            }
            if (!problem) return;
            box.style.outline = '2px solid var(--red)';
            problems.push(who + ': ' + problem);
        });
        return problems;
    }

    async function saveDay() {
        const status = document.getElementById('contestDayStatus');
        const date = document.getElementById('contestDate')?.value;
        if (!date) { if (status) status.textContent = 'Pick a date first.'; return; }
        if (busy) return;

        const monthKey = monthKeyFor(date);

        // The month is read again from the cloud right before the save, and
        // only this day is changed on it. The save sends the whole month, so
        // two panels open on two computers each sent back the month as they
        // had loaded it, and the second wiped the days the first had saved
        // (2026-11-03).
        let month;
        try {
            month = await fetchMonth(monthKey);
        } catch (error) {
            if (status) status.textContent = 'Not saved: could not read the latest copy first (' + (error?.message || error) + ').';
            return;
        }

        // Only the people on screen are rewritten. Anyone stored for this date
        // but not currently listed is left exactly as they were.
        //
        // This matters because of how surveys arrive: a call taken on Monday can
        // have its survey land on Thursday, so a day gets revisited days later
        // to add them. If that revisit happened with a different team selected,
        // rebuilding the whole day from the visible rows would delete everyone
        // who was not on screen. Entering a day as Everyone and coming back as
        // one team would silently drop the other hundred people.
        //
        // Clearing a box still means "this did not happen" for that person,
        // because a visible name with both boxes empty is removed below.
        const problems = findBadEntries();
        if (problems.length) {
            if (status) status.textContent = 'Not saved. Fix the boxes outlined in red: ' + problems.slice(0, 3).join('; ') + (problems.length > 3 ? '...' : '');
            return;
        }

        const day = Object.assign({}, month.days[date] || {});
        document.querySelectorAll('[data-contest-adherence]').forEach((input) => {
            const name = input.getAttribute('data-contest-adherence');
            const adherence = input.value === '' ? null : Number(input.value);
            const perfectInput = document.querySelector(`[data-contest-perfect="${CSS.escape(name)}"]`);
            const perfect = perfectInput && perfectInput.value !== '' ? Number(perfectInput.value) : 0;

            // A survey count typed here is a ruling, and the next pull must not
            // undo it. It is marked as typed when it differs from what was
            // there, or when it was typed before, so correcting one person does
            // not freeze everyone else saved on the same click.
            // A 0 typed into an empty box is a ruling too: the day had
            // surveys and none were perfect. Without this it looked like no
            // change, and the day stayed flagged however often it was typed.
            const before = day[name] || {};
            const typed = before.surveysTyped === true || perfect !== (Number(before.perfectSurveys) || 0)
                || (perfectInput && String(perfectInput.value).trim() === '0');

            if (adherence === null && !perfect && !typed) {
                delete day[name];
                return;
            }
            day[name] = {};
            if (typed) day[name].surveysTyped = true;
            if (Number.isFinite(adherence)) day[name].adherence = adherence;
            if (perfect) day[name].perfectSurveys = perfect;
        });

        if (Object.keys(day).length) month.days[date] = day;
        else delete month.days[date];

        busy = true;
        if (status) status.textContent = 'Saving to cloud storage...';
        try {
            await pushMonth(monthKey, month);
        } catch (error) {
            // Nothing was written anywhere, so say so plainly rather than
            // letting the screen imply it landed.
            if (status) status.textContent = 'Not saved: ' + (error?.message || error);
            busy = false;
            return;
        }
        busy = false;

        const people = Object.keys(day).length;
        if (status) status.textContent = `Saved ${people} ${people === 1 ? 'person' : 'people'} for ${date}.`;
        renderStandings();
    }

    /**
     * Fills the month from the daily uploads the app already holds.
     *
     * Shows what it found and what it could not work out before writing, then
     * saves in one go. It fills gaps only: anything already typed stays, since
     * a typed correction is the more reliable number of the two.
     */
    async function importFromUploads() {
        var status = document.getElementById('contestDayStatus');
        var say = function (message) { if (status) status.textContent = message; };
        if (busy) return;

        var api = contest();
        if (!api?.buildImportPreview) { say('The import is not available.'); return; }

        var date = document.getElementById('contestDate')?.value;
        var monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);
        // Every store, because the wizard's period type decides which one a
        // paste lands in and a single day pasted while the type still says
        // Week goes to weeklyData. buildImportPreview keeps only the periods
        // that pin to one day, so handing it all three cannot widen anything.
        var stores = importStores();

        var preview = api.buildImportPreview(stores, {
            monthKey: monthKey,
            names: namesForTeam(selectedTeam())
        });

        if (!preview.counts.days) {
            say(preview.notes.join(' '));
            return;
        }

        // Merged onto the month as it is in the cloud now, not as this panel
        // last loaded it, for the same reason as saveDay.
        try {
            await fetchMonth(monthKey);
        } catch (error) {
            say('Nothing was imported: could not read the latest copy first (' + (error?.message || error) + ').');
            return;
        }
        var merged = api.mergeImportIntoMonth(currentMonthData(), preview);
        var summary = 'Found ' + preview.counts.adherenceValues + ' adherence '
            + (preview.counts.adherenceValues === 1 ? 'number' : 'numbers')
            + ' and ' + preview.counts.surveyEntries + ' perfect '
            + (preview.counts.surveyEntries === 1 ? 'survey' : 'surveys')
            + ' across ' + preview.counts.days + ' day' + (preview.counts.days === 1 ? '' : 's')
            + ' for ' + preview.counts.people + ' ' + (preview.counts.people === 1 ? 'person' : 'people') + '.';

        var lines = [summary];
        preview.notes.forEach(function (note) { lines.push(note); });
        lines.push('', 'Fill in ' + merged.filled + ' ' + (merged.filled === 1 ? 'value' : 'values')
            + (merged.kept ? ', and ' + merged.kept + ' more that are stored differently' : '') + '?');

        if (!window.confirm(lines.join('\n'))) { say('Nothing was imported.'); return; }

        // A stored number that disagrees with the upload is asked about rather
        // than decided. Keeping it quietly is how a corrected upload gets
        // imported and changes nothing, which is exactly what happened.
        // Replacing it quietly would throw away a typed correction instead.
        if (merged.kept) {
            var replace = window.confirm(merged.kept + ' '
                + (merged.kept === 1 ? 'value is' : 'values are')
                + ' already stored with a different number than the upload has.\n\n'
                + 'OK to replace them with the upload.\n'
                + 'Cancel to keep what is stored and only fill the gaps.');
            if (replace) merged = api.mergeImportIntoMonth(currentMonthData(), preview, { overwrite: true });
        }

        busy = true;
        say('Saving to cloud storage...');
        try {
            await pushMonth(monthKey, merged.month);
        } catch (error) {
            say('Not saved: ' + (error?.message || error));
            busy = false;
            return;
        }
        loadedData = merged.month;
        busy = false;

        say('Imported ' + merged.filled + ' ' + (merged.filled === 1 ? 'value' : 'values') + '. '
            + (preview.needsSurveyCheck.length
                ? preview.needsSurveyCheck.length + ' person day'
                    + (preview.needsSurveyCheck.length === 1 ? '' : 's')
                    + ' still need perfect surveys typed in.'
                : ''));
        renderDayGrid();
        renderStandings();
    }

    function importStores() {
        return {
            dailyData: typeof dailyData !== 'undefined' ? dailyData : {},
            weeklyData: typeof weeklyData !== 'undefined' ? weeklyData : {},
            ytdData: typeof ytdData !== 'undefined' ? ytdData : {},
            dailyArchive: typeof getDailyArchive === 'function' ? getDailyArchive() : {}
        };
    }

    /**
     * Every upload that had surveys for each person on the team, what the pull
     * made of it, and what is stored. Read only: nothing is saved.
     *
     * When a survey count looks wrong this is how to see why, without a
     * console: the rates and response counts each upload carried, whether it
     * was used, and the per day numbers the standings are built from.
     */
    function traceText() {
        var api = contest();
        if (!api?.buildImportPreview) return 'The import is not available.';
        var date = document.getElementById('contestDate')?.value;
        var monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);
        var names = namesForTeam(selectedTeam());
        var preview = api.buildImportPreview(importStores(), { monthKey: monthKey, names: names });
        var trace = preview.surveyTrace || {};
        var stored = currentMonthData().days || {};
        var board = api.buildLeaderboard(currentMonthData()) || [];

        var md = function (iso) { var p = String(iso).split('-'); return Number(p[1]) + '/' + Number(p[2]); };
        var pct = function (q) {
            if (!q || q.rate === null) return '-';
            return q.rate + '% of ' + (q.responses === null ? '?' : q.responses);
        };

        var out = ['Month ' + monthKey + ', team ' + selectedTeam() + '.'];
        (preview.lastRead || []).forEach(function (r) {
            out.push('Surveys for ' + (r.from === r.to ? md(r.from) : md(r.from) + ' to ' + md(r.to)) + ' last read ' + md(r.on) + '.');
        });
        out.push('');
        var header = out.length;
        names.forEach(function (name) {
            var storedDays = Object.keys(stored).sort().filter(function (d) {
                var p = stored[d] && stored[d][name];
                return p && (Number(p.perfectSurveys) > 0 || p.surveysTyped);
            });
            var items = trace[name] || [];
            if (!items.length && !storedDays.length) return;

            var row = board.find(function (r) { return r.associate === name; });
            out.push(name + ': standings show ' + (row ? row.perfectSurvey : 0) + ' perfect surveys');
            var proof = (preview.surveyProof || {})[name];
            if (proof) {
                out.push('  Check: ' + (proof.proven
                    ? 'proven. Every one of the ' + proof.surveys + ' survey' + (proof.surveys === 1 ? '' : 's')
                        + ' the uploads hold has a known result, and ' + proof.perfect + ' were perfect.'
                    : proof.disagree
                        ? 'not proven. The uploads disagree about which surveys were perfect.'
                        : 'not proven. ' + (proof.surveys - proof.known) + ' of ' + proof.surveys
                            + ' surveys have no known result: ' + proof.open.map(function (o) {
                                return o.kind + ' ' + (o.start === o.end ? md(o.start) : md(o.start) + ' to ' + md(o.end));
                            }).join(', ') + '.'));
            }
            out.push('  Stored: ' + (storedDays.length
                ? storedDays.map(function (d) {
                    var p = stored[d][name];
                    return md(d) + ' = ' + (Number(p.perfectSurveys) || 0) + (p.surveysTyped ? ' (typed, kept over uploads)' : '');
                }).join(', ')
                : 'none'));
            items.slice().sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; })
                .forEach(function (it) {
                    var when = it.start === it.end ? md(it.start) : md(it.start) + ' to ' + md(it.end);
                    var q = it.questions || {};
                    var uploaded = it.uploadedAt ? ' (uploaded ' + md(it.uploadedAt.slice(0, 10)) + ')' : '';
                    out.push('  ' + it.kind + ' ' + when + uploaded
                        + ': rep ' + pct(q.cxRepOverall) + ', FCR ' + pct(q.fcr) + ', OE ' + pct(q.overallExperience)
                        + ' -> ' + (it.certain ? it.count + ' perfect' : 'open')
                        + ', ' + it.why);
                });
            out.push('');
        });
        if (out.length === header) out.push('No surveys found in any upload or stored day for this team this month.');
        return out.join('\n');
    }

    /**
     * Wipes the month on screen, for everyone, so a pull can fill it clean.
     *
     * Every day and every typed number in the month goes, not just one team,
     * because a pull fills the whole month and half a wipe would leave old
     * counts sitting beside new ones. Asked first, with the month named, since
     * it cannot be undone.
     */
    async function clearMonth() {
        var status = document.getElementById('contestDayStatus');
        var say = function (message) { if (status) status.textContent = message; };
        if (busy) return;

        var date = document.getElementById('contestDate')?.value;
        var monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);
        var days = Object.keys(currentMonthData().days || {}).length;

        if (!window.confirm('Delete every contest number for ' + monthKey + '?\n\n'
            + days + ' ' + (days === 1 ? 'day' : 'days') + ' will be cleared for everyone, including anything typed in by hand. '
            + 'Your uploads are not touched, so Pull from uploads fills it back in.\n\nThis cannot be undone.')) {
            say('Nothing was deleted.');
            return;
        }

        busy = true;
        say('Clearing...');
        var empty = { days: {} };
        try {
            await pushMonth(monthKey, empty);
        } catch (error) {
            say('Not cleared: ' + (error?.message || error));
            busy = false;
            return;
        }
        loadedMonth = monthKey;
        loadedData = empty;
        busy = false;
        say('Cleared ' + monthKey + '. Click Pull from uploads to fill it back in.');
        renderDayGrid();
        renderStandings();
    }

    function showTrace() {
        var panel = document.getElementById('contestTrace');
        var body = document.getElementById('contestTraceBody');
        if (!panel || !body) return;
        body.textContent = traceText();
        panel.style.display = 'block';
    }

    function copyTrace() {
        var text = document.getElementById('contestTraceBody')?.textContent || '';
        var copy = window.DevCoachModules?.uiUtils?.copyToClipboard;
        if (text && typeof copy === 'function') copy(text, { message: 'Copied.' });
    }

    /**
     * The standings as text.
     *
     * Carries the whole board rather than a caption, so it survives being
     * pasted on its own, read on a phone, or forwarded by somebody who never
     * saw the graphic.
     */
    function copyStandings() {
        const text = contest()?.buildCheckinPost(currentMonthData(), postOptions()) || '';
        if (!text) {
            graphicStatus('There are no entries to post yet.');
            return;
        }
        const copy = window.DevCoachModules?.uiUtils?.copyToClipboard;
        if (typeof copy === 'function') copy(text, { message: 'Post copied. Paste it straight into Teams.' });
    }

    /**
     * The full-screen raffle for the month on screen. A month with no tickets
     * yet (the 1st, before anything is pulled) opens without one, and the
     * raffle page picks last month on its own during a month's first week.
     */
    function raffleHref() {
        const monthKey = monthKeyFor(document.getElementById('contestDate')?.value);
        const tickets = contest()?.computeEntries(currentMonthData()) || [];
        return monthKey && tickets.length ? 'raffle?month=' + monthKey : 'raffle';
    }

    function resetDraw() {
        drawn = [];
        struck = [];
        const host = document.getElementById('contestDrawResult');
        if (host) { host.style.display = 'none'; host.innerHTML = ''; }
        const button = document.getElementById('contestDrawBtn');
        if (button) button.textContent = 'Draw a winner';
    }

    /**
     * Built to be shown on a shared screen: the name, big, and how many
     * tickets they had. The numbers that let anyone check the draw sit folded
     * under "How it was drawn" rather than on the screen.
     *
     * sittingOut names somebody taken out of this round only: this prize is
     * drawn without them, and their tickets are back in for the next one.
     */
    function draw(sittingOut) {
        const host = document.getElementById('contestDrawResult');
        if (!host) return;
        const date = document.getElementById('contestDate')?.value;
        const monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);
        const away = typeof sittingOut === 'string' && sittingOut ? sittingOut : '';
        // Prizes already announced for this month stay won: the draw starts after them.
        const recorded = contest()?.recordedWinners?.(monthKey) || [];
        const result = contest()?.drawWinner(currentMonthData(), undefined, { exclude: drawn.concat(recorded, away ? [away] : []) });
        host.style.display = 'block';

        const startOver = '<div style="margin-top: 10px; text-align: center;">'
            + '<button type="button" id="contestDrawReset" style="background: none; border: none; padding: 0; '
            + 'color: var(--text-secondary); text-decoration: underline; cursor: pointer; font-size: 0.85em;">'
            + 'Start the draw over</button></div>';

        if (!result) {
            if (away) {
                host.innerHTML = `<p style="margin: 0; text-align: center;">Nobody else is left to draw, so ${esc(away)} goes back in the bowl.</p>` + startOver;
                document.getElementById('contestDrawReset')?.addEventListener('click', resetDraw);
            } else if (drawn.length || recorded.length) {
                host.innerHTML = '<p style="margin: 0; text-align: center;">Everybody with a ticket has been drawn.</p>' + startOver;
                document.getElementById('contestDrawReset')?.addEventListener('click', resetDraw);
            } else {
                // On the 1st the date opens on the new month, which has no
                // tickets yet, and last month's draw is one date pick away.
                const m = Number(monthKey.split('-')[1]);
                const last = MONTH_NAMES[(m + 10) % 12];
                host.textContent = `No tickets for ${monthLabelFor(monthKey)} yet. To draw ${last}, pick any ${last} date above.`;
            }
            return;
        }

        const earlier = drawn.slice();
        drawn.push(result.associate);

        const n = (value) => Number(value).toLocaleString('en-US');
        const share = (100 * result.chancesHeld / result.chances).toFixed(1);
        const tickets = result.entriesHeld === 1 ? '1 ticket' : `${n(result.entriesHeld)} tickets`;
        const worth = result.chancesHeld === 1 ? '1 chance' : `${n(result.chancesHeld)} chances`;

        // Only winners are listed: anybody taken out is left off, so a
        // screenshot never shows who was not there.
        const earlierWinners = recorded.concat(earlier.filter((name) => !struck.includes(name)));
        const earlierList = earlierWinners.map(esc).join(', ');

        host.innerHTML = `<div style="text-align: center; padding: 8px 0;">
                <div class="contest-draw-name" style="font-size: 2.4em; font-weight: 800; line-height: 1.2;">🎉 ${esc(result.associate)}
                    <button type="button" id="contestDrawStrike" class="contest-draw-x" title="Take ${esc(result.associate)} out"
                        aria-label="Take ${esc(result.associate)} out" aria-expanded="false"
                        style="vertical-align: middle; width: 28px; height: 28px; padding: 0; border: 1px solid var(--border); border-radius: 50%;
                        background: var(--bg-surface); color: var(--text-secondary); font-size: 16px; line-height: 1; cursor: pointer;">×</button>
                </div>
                <div id="contestDrawChoice" hidden style="margin-top: 8px;">
                    <button type="button" id="contestDrawThisRound" class="btn-secondary" title="Tickets go back in the bowl for later">Out of this round</button>
                    <button type="button" id="contestDrawOut" class="btn-secondary" title="Not here, or doesn't qualify">Out of the raffle</button>
                    <div style="margin-top: 4px; font-size: 0.85em; color: var(--text-secondary);">This round puts their tickets back for the next prize. The raffle takes them out for good.</div>
                </div>
                <div style="margin-top: 6px; font-size: 1.1em; color: var(--text-secondary);">${tickets}</div>
                ${result.wonWith ? `<div style="margin-top: 4px; color: var(--text-secondary);">Winning ticket: ${esc(result.wonWith)}</div>` : ''}
            </div>
            ${earlierWinners.length ? `<div style="text-align: center; font-size: 0.9em; color: var(--text-secondary);">Already drawn: ${earlierList}</div>` : ''}
            <details style="margin-top: 10px; font-size: 0.85em; color: var(--text-secondary);">
                <summary style="cursor: pointer;">How it was drawn</summary>
                <div style="margin-top: 6px;">
                    Drew chance ${n(result.draw + 1)} of ${n(result.chances)}. They held ${tickets}, worth ${worth} (${share}% odds).
                    Each person's chances are their tickets times their tickets, so more tickets count for more.
                    ${earlier.length || recorded.length ? 'Anyone already drawn was left out of this one. ' : ''}${away ? 'One person sat this one out and is back in the bowl for the next. ' : ''}The winning ticket was earned by ${esc(result.wonBy)}.
                </div>
            </details>
            ${startOver}`;
        document.getElementById('contestDrawReset')?.addEventListener('click', resetDraw);
        // The x asks which way out, and either way the prize is drawn again.
        document.getElementById('contestDrawStrike')?.addEventListener('click', (event) => {
            const choice = document.getElementById('contestDrawChoice');
            if (!choice) return;
            choice.hidden = !choice.hidden;
            event.currentTarget.setAttribute('aria-expanded', String(!choice.hidden));
        });
        // Out of the raffle: they stay in drawn, so they stay out of the bowl.
        document.getElementById('contestDrawOut')?.addEventListener('click', () => {
            struck.push(result.associate);
            draw();
        });
        // Out of this round: their tickets go back in once this prize is drawn.
        document.getElementById('contestDrawThisRound')?.addEventListener('click', () => {
            drawn = drawn.filter((name) => name !== result.associate);
            draw(result.associate);
        });

        const button = document.getElementById('contestDrawBtn');
        if (button) button.textContent = 'Draw another';
    }

    // ============================================
    // THE GRAPHIC
    // ============================================

    var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];

    /** "2026-09" reads as "September 2026" on the card and in the post. */
    function monthLabelFor(monthKey) {
        var parts = String(monthKey || '').split('-');
        var month = MONTH_NAMES[Number(parts[1]) - 1];
        return month ? month + ' ' + parts[0] : String(monthKey || '');
    }

    /** What the post and the graphic both cover: the team on screen. */
    function postOptions() {
        var team = selectedTeam();
        var monthKey = monthKeyFor(document.getElementById('contestDate')?.value)
            || (window.DevCoachModules?.sharedUtils?.formatLocalDate?.() || new Date().toLocaleDateString('en-CA')).slice(0, 7);
        return {
            monthLabel: monthLabelFor(monthKey),
            target: contest()?.adherenceTarget(),
            teamLabel: team === '__all__' ? 'Everyone' : 'Team ' + team,
            names: namesForTeam(team),
            adherence: contest()?.buildAdherenceSummary?.(currentMonthData()),
            // The days themselves, so the card's "counted through" line reads
            // the same span the check in post does. Without them it falls back
            // to the last day a ticket was earned, which is earlier than the
            // truth on any day nobody hit the target.
            days: currentMonthData()?.days || null
        };
    }

    function renderGraphic() {
        var host = document.getElementById('contestGraphicExport');
        if (!host) return;
        var build = contest()?.buildStandingsGraphicHtml;
        if (typeof build !== 'function') { host.innerHTML = ''; return; }
        host.innerHTML = build(contest().buildLeaderboard(currentMonthData()), postOptions());
    }

    /**
     * Rasterises the card.
     *
     * The clone is pinned to the light theme, and that is not a nicety.
     * styles-v2.css repaints every inline light background to #1f2a3e and
     * forces text to #e2e8f0 whenever dark mode is on, with !important,
     * app-wide. html2canvas reads computed style off the live DOM, so without
     * this a supervisor working in dark mode exports a half-navy, unreadable
     * card.
     *
     * It pins rather than removes because the stylesheet has two independent
     * dark triggers: the app's own [data-theme="dark"] toggle, and
     * @media (prefers-color-scheme: dark) scoped to :root:not([data-theme="light"]),
     * which fires off the operating system whatever the toggle says. Removing
     * the attribute beats the first and leaves the second, so a machine set to
     * dark still exported dark surfaces. Setting it to "light" beats both,
     * because that is exactly what the media query's own guard excludes.
     * The graphic is always a light card, whatever theme anything is wearing.
     */
    async function renderGraphicToCanvas() {
        var el = document.getElementById('contestGraphicExport');
        if (!el || !el.firstChild) return null;

        await window.DevCoachModules?.assetLoader?.ensureHtml2Canvas?.();

        return window.html2canvas(el, {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',
            logging: false,
            onclone: function (doc) {
                if (doc && doc.documentElement) doc.documentElement.setAttribute('data-theme', 'light');
            }
        });
    }

    function graphicStatus(message) {
        var host = document.getElementById('contestGraphicStatus');
        if (host) host.textContent = message || '';
    }

    async function copyGraphic() {
        var ui = window.DevCoachModules?.uiUtils;
        try {
            // Handed over while the picture is still drawing, so the clipboard
            // write starts inside the click. Awaiting the canvas first lost the
            // click and the browser refused the write.
            var result = await ui.copyImage(renderGraphicToCanvas());
            if (result.state !== 'copied') throw new Error(result.reason);
            graphicStatus('');
            if (ui.showToast) ui.showToast('Graphic copied. Paste it into Teams.');
        } catch (error) {
            // Clipboard image writing needs a secure context and a permission,
            // and neither is guaranteed. Say what happened and point at the
            // button that does not need it.
            const host = document.getElementById('contestGraphicStatus');
            if (host) {
                host.textContent = 'Could not copy the image: ' + (error?.message || error) + ' ';
                const link = document.createElement('button');
                link.type = 'button';
                link.id = 'contestDownloadGraphicBtn';
                link.className = 'btn-secondary';
                link.textContent = 'Download it instead';
                link.addEventListener('click', downloadGraphic);
                host.appendChild(link);
            }
        }
    }

    async function downloadGraphic() {
        try {
            var canvas = await renderGraphicToCanvas();
            if (!canvas) { graphicStatus('There is nothing to download yet.'); return; }
            var link = document.createElement('a');
            link.download = 'raffle-standings-' + (monthKeyFor(document.getElementById('contestDate')?.value)
                || new Date().toISOString().slice(0, 7)) + '.png';
            link.href = canvas.toDataURL('image/png');
            link.click();
            graphicStatus('');
        } catch (error) {
            graphicStatus('Could not build the image: ' + (error?.message || error));
        }
    }

    // ============================================
    // MOUNT
    // ============================================

    function show() {
        const section = document.getElementById('contestSection');
        if (!section) return;

        if (!rendered) {
            section.innerHTML = panelHtml();
            const dateInput = document.getElementById('contestDate');
            // Today where Scott is, not in UTC: after 5 pm Phoenix the UTC date is
            // already tomorrow, and an entry landed on the wrong day or month.
            if (dateInput && !dateInput.value) dateInput.value = (window.DevCoachModules?.sharedUtils?.formatLocalDate?.() || new Date().toLocaleDateString('en-CA'));

            document.getElementById('contestDate')?.addEventListener('change', loadMonthAndRender);
            document.getElementById('contestTeam')?.addEventListener('change', () => { renderDayGrid(); renderStandings(); });
            document.getElementById('contestSaveDayBtn')?.addEventListener('click', saveDay);
            document.getElementById('contestImportBtn')?.addEventListener('click', importFromUploads);
            document.getElementById('contestTraceBtn')?.addEventListener('click', showTrace);
            document.getElementById('contestClearBtn')?.addEventListener('click', clearMonth);
            document.getElementById('contestTraceCopyBtn')?.addEventListener('click', copyTrace);
            document.getElementById('contestCopyBtn')?.addEventListener('click', copyStandings);
            document.getElementById('contestCopyGraphicBtn')?.addEventListener('click', copyGraphic);
            document.getElementById('contestDrawBtn')?.addEventListener('click', () => draw());
            document.getElementById('contestAwardsDrawBtn')?.addEventListener('click', drawAllAwards);
            document.getElementById('contestAwardsPostBtn')?.addEventListener('click', copyAwardsPost);
            document.getElementById('contestRaffleLink')?.addEventListener('click', (event) => { event.currentTarget.href = raffleHref(); });
            rendered = true;
        }

        loadMonthAndRender();
    }

    // ============================================
    // GIFT CARD AWARDS (modules/kpi-awards.module.js)
    // ============================================
    // The draw is saved into the month in R2, so a refresh or another computer
    // shows the same winners instead of drawing new ones.

    function awardsApi() {
        return window.DevCoachModules?.kpiAwards;
    }

    function awardsMonthKey() {
        return monthKeyFor(document.getElementById('contestDate')?.value);
    }

    function awardsNameFor(fullName) {
        return typeof getEmployeeNickname === 'function' ? getEmployeeNickname(fullName) : '';
    }

    function currentPools() {
        const api = awardsApi();
        const monthKey = awardsMonthKey();
        if (!api || !monthKey) return null;
        return api.buildPools(currentMonthData(), importStores(), monthKey, namesForTeam(selectedTeam()));
    }

    function awardsSay(text) {
        const host = document.getElementById('contestAwardsStatus');
        if (host) host.textContent = text || '';
    }

    function renderAwards() {
        const api = awardsApi();
        const poolsHost = document.getElementById('contestAwardsPools');
        const winnersHost = document.getElementById('contestAwardsWinners');
        if (!api || !poolsHost || !winnersHost) return;
        const monthKey = awardsMonthKey();
        const pools = currentPools();
        if (!pools) { poolsHost.innerHTML = ''; winnersHost.innerHTML = ''; return; }

        const rows = api.summarize(pools).map((s) => `<tr>
                <td style="padding: 4px 10px 4px 0; color: var(--text-primary);">${esc(s.label)}</td>
                <td style="padding: 4px 10px; text-align: right;">${s.prizes}</td>
                <td style="padding: 4px 10px; text-align: right;">${s.people}</td>
                <td style="padding: 4px 10px; text-align: right;">${s.tickets}</td>
            </tr>`).join('');
        poolsHost.innerHTML = `<table style="border-collapse: collapse; margin-bottom: 12px; font-size: 0.9em; color: var(--text-primary);">
                <thead><tr style="color: var(--text-secondary);"><th style="text-align: left; padding: 4px 10px 4px 0;">Drawing</th>
                <th style="padding: 4px 10px;">Cards</th><th style="padding: 4px 10px;">People with tickets</th><th style="padding: 4px 10px;">Tickets</th></tr></thead>
                <tbody>${rows}</tbody></table>`;

        const saved = currentMonthData().kpiAwards;
        const drawBtn = document.getElementById('contestAwardsDrawBtn');
        if (drawBtn) drawBtn.textContent = saved?.winners?.length ? 'Draw again from scratch' : 'Draw the winners';
        if (!saved?.winners?.length) { winnersHost.innerHTML = ''; return; }

        const notes = [];
        if (saved.moved) notes.push(`${saved.moved} prize${saved.moved === 1 ? '' : 's'} moved to Adherence because nobody else had tickets in that drawing.`);
        if (saved.unawarded) notes.push(`${saved.unawarded} card${saved.unawarded === 1 ? ' was' : 's were'} not given: nobody left had tickets.`);
        winnersHost.innerHTML = `<div style="font-size: 0.85em; color: var(--text-secondary); margin-bottom: 8px;">Drawn ${esc(saved.drawnOn || '')} for team ${esc(saved.team || '')}. ${esc(notes.join(' '))}</div>`
            + saved.winners.map((w, i) => `<div style="padding: 10px 12px; margin-bottom: 8px; background: var(--bg-surface-sunken); border: 1px solid var(--border); border-radius: 6px;">
                <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
                    <strong style="color: var(--text-primary);">${esc(w.associate)}</strong>
                    <span style="color: var(--text-secondary);">${esc(w.label)}, $${esc(w.amount)}</span>
                    <button type="button" class="btn-secondary" data-award-copy="${i}">Copy their message</button>
                    <button type="button" class="btn-secondary" data-award-redraw="${i}" title="Can't take it (left, on leave): draw this card again">Redraw this card</button>
                </div>
                <div style="margin-top: 6px; color: var(--text-primary); font-size: 0.9em;">${esc(api.winnerMessage(w, monthKey, awardsNameFor))}</div>
            </div>`).join('');
        winnersHost.querySelectorAll('[data-award-copy]').forEach((b) => b.addEventListener('click', () => copyAwardMessage(Number(b.getAttribute('data-award-copy')))));
        winnersHost.querySelectorAll('[data-award-redraw]').forEach((b) => b.addEventListener('click', () => redrawAward(Number(b.getAttribute('data-award-redraw')))));
    }

    /** Re-reads the month, puts the awards on it, saves. */
    async function saveAwards(monthKey, awards) {
        const month = await fetchMonth(monthKey);
        const next = Object.assign({}, month, { kpiAwards: awards });
        await pushMonth(monthKey, next);
        loadedData = next;
    }

    async function drawAllAwards() {
        const api = awardsApi();
        const monthKey = awardsMonthKey();
        if (!api || !monthKey || busy) return;
        const saved = currentMonthData().kpiAwards;
        if (saved?.winners?.length && !window.confirm('Winners are already drawn for ' + monthLabelFor(monthKey) + '. Throw them away and draw all 12 again?')) return;
        const today = window.DevCoachModules?.sharedUtils?.formatLocalDate?.() || new Date().toLocaleDateString('en-CA');
        if (today.slice(0, 7) <= monthKey && !window.confirm(monthLabelFor(monthKey) + ' is not over yet, so its last week and whole month tickets are not in. Draw anyway?')) return;

        const pools = currentPools();
        const result = api.drawAwards(pools);
        if (!result.winners.length) { awardsSay('Nobody on this team has a ticket yet. Click Pull from uploads, and check the full week uploads are in.'); return; }
        busy = true;
        awardsSay('Saving the draw...');
        try {
            await saveAwards(monthKey, {
                drawnOn: today, team: selectedTeam(),
                winners: result.winners, moved: result.moved, unawarded: result.unawarded
            });
            awardsSay('Drawn and saved.');
        } catch (error) {
            awardsSay('Drawn but not saved, so a refresh would lose it: ' + (error?.message || error));
            loadedData = Object.assign({}, loadedData, { kpiAwards: { drawnOn: today, team: selectedTeam(), winners: result.winners, moved: result.moved, unawarded: result.unawarded } });
        }
        busy = false;
        renderAwards();
    }

    async function redrawAward(index) {
        const api = awardsApi();
        const monthKey = awardsMonthKey();
        const saved = currentMonthData().kpiAwards;
        const old = saved?.winners?.[index];
        if (!api || !old || busy) return;
        if (!window.confirm('Take this card from ' + old.associate + ' and draw it again? They will not be drawn again this month.')) return;
        const pick = api.redrawOne(currentPools(), saved.winners, index, { exclude: saved.removed || [] });
        if (!pick) { awardsSay('Nobody else has a ' + old.label + ' ticket, so the card stays with ' + old.associate + '.'); return; }
        const winners = saved.winners.slice();
        winners[index] = pick;
        busy = true;
        try {
            await saveAwards(monthKey, Object.assign({}, saved, { winners, removed: (saved.removed || []).concat([old.associate]) }));
            awardsSay(old.label + ' card redrawn: ' + pick.associate + '.');
        } catch (error) {
            awardsSay('Not saved: ' + (error?.message || error));
        }
        busy = false;
        renderAwards();
    }

    function copyAwardMessage(index) {
        const w = currentMonthData().kpiAwards?.winners?.[index];
        const copy = window.DevCoachModules?.uiUtils?.copyToClipboard;
        if (w && typeof copy === 'function') copy(awardsApi().winnerMessage(w, awardsMonthKey(), awardsNameFor), { message: 'Message copied.' });
    }

    function copyAwardsPost() {
        const winners = currentMonthData().kpiAwards?.winners || [];
        if (!winners.length) { awardsSay('Draw the winners first.'); return; }
        const copy = window.DevCoachModules?.uiUtils?.copyToClipboard;
        if (typeof copy === 'function') copy(awardsApi().teamPost(winners, awardsMonthKey(), awardsNameFor), { message: 'Post copied. Paste it straight into Teams.' });
    }

    /** Fetches the month from R2, then paints. Nothing renders from a guess. */
    async function loadMonthAndRender() {
        const status = document.getElementById('contestDayStatus');
        const date = document.getElementById('contestDate')?.value;
        const monthKey = monthKeyFor(date) || new Date().toISOString().slice(0, 7);

        if (loadedMonth === monthKey) { renderDayGrid(); renderStandings(); return; }
        resetDraw();

        if (status) status.textContent = 'Loading from cloud storage...';
        try {
            await fetchMonth(monthKey);
            if (status) status.textContent = '';
        } catch (error) {
            // No local fallback on purpose: showing an empty grid as though it
            // were the real state is how someone types a day twice.
            if (status) status.textContent = 'Could not reach cloud storage: ' + (error?.message || error);
            const grid = document.getElementById('contestDayGrid');
            if (grid) grid.innerHTML = '<p style="color: var(--text-secondary);">Cannot load the contest without a connection. Nothing is stored on this computer.</p>';
            return;
        }
        renderDayGrid();
        renderStandings();
    }

    window.DevCoachModules = window.DevCoachModules || {};
    window.DevCoachModules.contestUi = { show, renderDayGrid, renderStandings, renderGraphic, saveDay, importFromUploads, clearMonth, draw, copyStandings, copyGraphic, downloadGraphic, loadMonthAndRender };
})();
