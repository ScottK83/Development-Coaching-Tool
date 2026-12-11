/* ========================================
   KPI GIFT CARD AWARDS
   A month's gift cards, drawn KPI by KPI, each winner told why.

   Scott, 2026-12-11: "$240 in gift cards ... award my people for doing a good
   job in their 5 KPIs, except reliability ... tells them why ... random for
   people who hit adherence individual days, weeks." He picked 12 cards of $20.

   Four drawings, one per KPI, so every prize carries its own reason:
     - Adherence (6): the contest's own tickets, a day, a week and the month
       at target (contest.computeEntries).
     - AHT (2): a week at or under the AHT goal, and the month.
     - Sentiment (2): a week at or over the sentiment goal, and the month.
     - Rep Sat (2): the contest's perfect survey tickets.

   AHT and Sentiment come from the full week and full month uploads, not the
   contest's typed days: those uploads carry both, weighted properly, and the
   contest store only holds adherence and surveys.

   Nobody wins twice. The small KPI pools are drawn first and adherence last,
   since adherence has the most people holding tickets; a KPI prize nobody is
   left to win moves to the adherence drawing. Inside a drawing a person's
   pull is their tickets squared, the raffle's rule since 2026-09-30.

   Pure: stores, roster and randomness all come in as arguments.
   ======================================== */

(function () {
    'use strict';

    var PRIZE_AMOUNT = 20;

    // In drawing order. See the header for why adherence is last.
    var PRIZE_PLAN = [
        { kpi: 'aht', label: 'AHT', count: 2 },
        { kpi: 'sentiment', label: 'Sentiment', count: 2 },
        { kpi: 'repSat', label: 'Rep Sat', count: 2 },
        { kpi: 'adherence', label: 'Adherence', count: 6 }
    ];

    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];

    var ISO = /^\d{4}-\d{2}-\d{2}$/;

    function contest() {
        return window.DevCoachModules && window.DevCoachModules.contest;
    }

    function num(value) {
        if (value === null || value === undefined || value === '') return null;
        var n = parseFloat(value);
        return Number.isFinite(n) ? n : null;
    }

    function addDays(iso, count) {
        var at = new Date(iso + 'T12:00:00Z');
        at.setUTCDate(at.getUTCDate() + count);
        return at.toISOString().slice(0, 10);
    }

    function monthEnd(monthKey) {
        var parts = monthKey.split('-').map(Number);
        return new Date(Date.UTC(parts[0], parts[1], 0)).toISOString().slice(0, 10);
    }

    function monthName(monthKey) {
        return MONTHS[Number(String(monthKey).split('-')[1]) - 1] || '';
    }

    function dayLabel(iso) {
        var parts = String(iso).split('-').map(Number);
        return MONTHS[parts[1] - 1] + ' ' + parts[2];
    }

    /** The goal for the month's year, from the same table the rest of the app uses. */
    function targets(monthKey) {
        var profiles = window.DevCoachModules && window.DevCoachModules.metricProfiles;
        var year = Number(String(monthKey).slice(0, 4));
        var read = function (key, fallback) {
            var t = profiles && profiles.getYearTarget && profiles.getYearTarget(key, year);
            return t && Number.isFinite(t.value) ? t.value : fallback;
        };
        var adherence = contest() && contest().adherenceTarget ? contest().adherenceTarget() : 93;
        return { aht: read('aht', 426), sentiment: read('overallSentiment', 88), adherence: adherence };
    }

    // ============================================
    // AHT AND SENTIMENT TICKETS
    // ============================================

    /**
     * The full weeks and the full month an upload store holds for monthKey.
     *
     * A week (Monday to Sunday) belongs to the month that holds its Thursday,
     * so the week of Nov 30 is December's and the week of Dec 28 is too: every
     * week lands in exactly one month. Partial weeks and month to date uploads
     * are skipped, since they are a stretch still running.
     */
    function periodsFor(stores, monthKey) {
        var found = {};
        [(stores && stores.weeklyData) || {}, (stores && stores.ytdData) || {}].forEach(function (store) {
            Object.keys(store).forEach(function (key) {
                var period = store[key] || {};
                var meta = period.metadata || {};
                var bits = String(key).split('|');
                var start = String(meta.startDate || bits[0] || '');
                var end = String(meta.endDate || bits[1] || '');
                if (!ISO.test(start) || !ISO.test(end)) return;
                var type = String(meta.periodType || '');

                var kind = null;
                var weekday = new Date(start + 'T12:00:00Z').getUTCDay();
                if (type === 'week' && weekday === 1 && end === addDays(start, 6)
                    && addDays(start, 3).slice(0, 7) === monthKey) kind = 'week';
                if (type === 'month' && start === monthKey + '-01' && end === monthEnd(monthKey)) kind = 'month';
                if (!kind) return;

                var id = start + '|' + end;
                var uploadedAt = String(meta.uploadedAt || '');
                // The same period filed twice: the newer upload wins.
                if (found[id] && found[id].uploadedAt >= uploadedAt) return;
                found[id] = { kind: kind, start: start, end: end, uploadedAt: uploadedAt, employees: period.employees || [] };
            });
        });
        return Object.keys(found).sort().map(function (id) { return found[id]; });
    }

    /**
     * One ticket per full week, and one for the month, at the goal.
     *
     * Judged the way the app prints them: AHT in whole seconds, sentiment to
     * one decimal. An AHT of 0 or no calls is no calls, never a win.
     */
    function buildKpiTickets(stores, monthKey, names) {
        var allowed = null;
        if (Array.isArray(names)) {
            allowed = {};
            names.forEach(function (n) { allowed[String(n).trim()] = true; });
        }
        var goal = targets(monthKey);
        var out = { aht: [], sentiment: [] };

        periodsFor(stores, monthKey).forEach(function (period) {
            period.employees.forEach(function (row) {
                var name = String((row && row.name) || '').trim();
                if (!name || (allowed && !allowed[name])) return;

                var aht = num(row.aht);
                var calls = num(row.totalCalls);
                var hasCalls = aht !== null && aht > 0 && (calls === null || calls > 0);
                if (hasCalls && Math.round(aht) <= goal.aht) {
                    out.aht.push({ associate: name, kind: period.kind, start: period.start, value: Math.round(aht) });
                }

                var sentiment = num(row.overallSentiment);
                if (sentiment !== null && Math.round(sentiment * 10) / 10 >= goal.sentiment) {
                    out.sentiment.push({ associate: name, kind: period.kind, start: period.start, value: Math.round(sentiment * 10) / 10 });
                }
            });
        });
        return out;
    }

    // ============================================
    // POOLS
    // ============================================

    /**
     * Every ticket in every drawing, per person, with what earned it.
     *
     * Returns { adherence, aht, sentiment, repSat }, each a map of name to
     * { tickets, days, weeks, month, surveys, best }.
     */
    function buildPools(monthData, stores, monthKey, names, options) {
        var allowed = null;
        if (Array.isArray(names)) {
            allowed = {};
            names.forEach(function (n) { allowed[String(n).trim()] = true; });
        }
        var pools = { adherence: {}, aht: {}, sentiment: {}, repSat: {} };
        var slot = function (pool, name) {
            return pools[pool][name] || (pools[pool][name] = { tickets: 0, days: 0, weeks: 0, month: false, surveys: 0, best: null });
        };

        var entries = contest() ? contest().computeEntries(monthData || { days: {} }, options) : [];
        entries.forEach(function (e) {
            if (allowed && !allowed[e.associate]) return;
            if (e.reason === 'perfect-survey') {
                var r = slot('repSat', e.associate);
                r.tickets += 1;
                r.surveys += 1;
                return;
            }
            var a = slot('adherence', e.associate);
            a.tickets += 1;
            if (e.reason === 'daily-adherence') a.days += 1;
            if (e.reason === 'weekly-adherence') a.weeks += 1;
            if (e.reason === 'monthly-adherence') a.month = true;
        });

        var kpi = buildKpiTickets(stores, monthKey, names);
        ['aht', 'sentiment'].forEach(function (pool) {
            kpi[pool].forEach(function (t) {
                var s = slot(pool, t.associate);
                s.tickets += 1;
                if (t.kind === 'week') s.weeks += 1;
                if (t.kind === 'month') s.month = true;
                // Best week: lowest handle time, highest sentiment.
                if (t.kind === 'week' && (s.best === null || (pool === 'aht' ? t.value < s.best : t.value > s.best))) s.best = t.value;
            });
        });
        return pools;
    }

    /** People and tickets in each drawing, for the panel's summary. */
    function summarize(pools) {
        return PRIZE_PLAN.map(function (p) {
            var people = Object.keys(pools[p.kpi] || {});
            return {
                kpi: p.kpi, label: p.label, prizes: p.count,
                people: people.length,
                tickets: people.reduce(function (sum, n) { return sum + pools[p.kpi][n].tickets; }, 0)
            };
        });
    }

    // ============================================
    // THE DRAW
    // ============================================

    /** A whole number from 0 to n - 1, every one equally likely. */
    function randomBelow(n) {
        if (window.crypto && window.crypto.getRandomValues) {
            var buffer = new Uint32Array(1);
            var limit = Math.floor(0x100000000 / n) * n;
            do { window.crypto.getRandomValues(buffer); } while (buffer[0] >= limit);
            return buffer[0] % n;
        }
        return Math.floor(Math.random() * n);
    }

    /** One winner from a pool, tickets squared, leaving out anyone in `out`. */
    function drawOne(pool, out, random) {
        var names = Object.keys(pool || {}).sort().filter(function (n) { return !out[n] && pool[n].tickets > 0; });
        if (!names.length) return null;
        var weights = names.map(function (n) { return pool[n].tickets * pool[n].tickets; });
        var total = weights.reduce(function (s, w) { return s + w; }, 0);
        var pick = (random || randomBelow)(total);
        for (var i = 0, covered = 0; i < names.length; i += 1) {
            covered += weights[i];
            if (pick < covered) return { associate: names[i], chances: weights[i], of: total };
        }
        return { associate: names[names.length - 1], chances: weights[names.length - 1], of: total };
    }

    /**
     * All twelve prizes. options.exclude keeps people out of every drawing;
     * options.random(n) replaces the crypto draw (tests and replays).
     */
    function drawAwards(pools, options) {
        var opts = options || {};
        var out = {};
        (opts.exclude || []).forEach(function (n) { out[n] = true; });
        var winners = [];
        var carried = 0;
        var unawarded = 0;

        PRIZE_PLAN.forEach(function (plan) {
            var count = plan.count + (plan.kpi === 'adherence' ? carried : 0);
            for (var i = 0; i < count; i += 1) {
                var pick = drawOne(pools[plan.kpi], out, opts.random);
                if (!pick) {
                    if (plan.kpi === 'adherence') unawarded += count - i;
                    else carried += count - i;
                    break;
                }
                out[pick.associate] = true;
                winners.push({
                    associate: pick.associate, kpi: plan.kpi, label: plan.label, amount: PRIZE_AMOUNT,
                    chances: pick.chances, of: pick.of, earned: pools[plan.kpi][pick.associate]
                });
            }
        });
        return { winners: winners, moved: carried, unawarded: unawarded };
    }

    /**
     * One prize again, for a winner who can't take it. Everyone already
     * holding a prize stays out, and so does the person it is taken from.
     */
    function redrawOne(pools, winners, index, options) {
        var opts = options || {};
        var old = winners[index];
        if (!old) return null;
        var out = {};
        (opts.exclude || []).concat([old.associate]).forEach(function (n) { out[n] = true; });
        winners.forEach(function (w) { out[w.associate] = true; });
        var pick = drawOne(pools[old.kpi], out, opts.random);
        if (!pick) return null;
        return {
            associate: pick.associate, kpi: old.kpi, label: old.label, amount: old.amount,
            chances: pick.chances, of: pick.of, earned: pools[old.kpi][pick.associate]
        };
    }

    // ============================================
    // THE WORDS
    // ============================================
    //
    // Associate facing: praise first, no dashes, at most two emojis, no
    // reliability or hours.

    function plural(n, one, many) {
        return n + ' ' + (n === 1 ? one : many);
    }

    function list(parts) {
        if (parts.length < 2) return parts.join('');
        return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
    }

    /** Why this person won, as one sentence fragment. */
    function reasonText(award, monthKey) {
        var goal = targets(monthKey);
        var e = award.earned || {};
        var month = monthName(monthKey);
        var spans = [];
        if (e.weeks) spans.push(plural(e.weeks, 'week', 'weeks'));
        if (e.month) spans.push('for all of ' + month);

        if (award.kpi === 'adherence') {
            var parts = [];
            if (e.days) parts.push('on ' + plural(e.days, 'day', 'days'));
            if (e.weeks) parts.push('for ' + plural(e.weeks, 'full week', 'full weeks'));
            if (e.month) parts.push('for all of ' + month);
            return 'your adherence was ' + goal.adherence + '% or better ' + list(parts);
        }
        if (award.kpi === 'aht') {
            return 'you kept your handle time at ' + goal.aht + ' seconds or under in ' + list(spans)
                + (e.best !== null && e.best !== undefined ? ', with your best week at ' + e.best + ' seconds' : '');
        }
        if (award.kpi === 'sentiment') {
            return 'your overall sentiment was ' + goal.sentiment + '% or better in ' + list(spans)
                + (e.best !== null && e.best !== undefined ? ', with your best week at ' + e.best.toFixed(1) + '%' : '');
        }
        if (award.kpi === 'repSat') {
            return 'customers gave you ' + plural(e.surveys || 0, 'perfect survey', 'perfect surveys');
        }
        return '';
    }

    /** The note to the winner. nameFor turns a full name into what they go by. */
    function winnerMessage(award, monthKey, nameFor) {
        var first = (typeof nameFor === 'function' && nameFor(award.associate)) || String(award.associate).split(' ')[0];
        var tickets = (award.earned && award.earned.tickets) || 0;
        return 'Hi ' + first + ', thank you for a great ' + monthName(monthKey) + '! 🎉 '
            + 'You won a $' + award.amount + ' gift card in our ' + award.label + ' drawing. '
            + capital(reasonText(award, monthKey)) + ', which earned you ' + plural(tickets, 'ticket', 'tickets') + '. '
            + 'That work makes a real difference for our customers and the team. Keep it up!';
    }

    function capital(text) {
        return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
    }

    /** The post for the team channel: every winner and why. */
    function teamPost(awards, monthKey, nameFor) {
        var month = monthName(monthKey);
        var byKpi = {};
        (awards || []).forEach(function (a) { (byKpi[a.kpi] = byKpi[a.kpi] || []).push(a); });
        var lines = ['🎁 ' + month + ' gift card winners!', '',
            'Thank you all for a strong ' + month + '. Every day, week and survey that hit the goal earned a ticket, and each KPI had its own drawing.', ''];
        ['adherence', 'aht', 'sentiment', 'repSat'].forEach(function (kpi) {
            var group = byKpi[kpi];
            if (!group || !group.length) return;
            lines.push(group[0].label + ':');
            group.forEach(function (a) {
                lines.push('• ' + a.associate + ': ' + reasonText(a, monthKey) + '.');
            });
            lines.push('');
        });
        lines.push('Congratulations, and thank you for the work behind these numbers!');
        return lines.join('\n');
    }

    window.DevCoachModules = window.DevCoachModules || {};
    window.DevCoachModules.kpiAwards = {
        PRIZE_AMOUNT: PRIZE_AMOUNT,
        PRIZE_PLAN: PRIZE_PLAN,
        targets: targets,
        periodsFor: periodsFor,
        buildKpiTickets: buildKpiTickets,
        buildPools: buildPools,
        summarize: summarize,
        drawAwards: drawAwards,
        redrawOne: redrawOne,
        reasonText: reasonText,
        winnerMessage: winnerMessage,
        teamPost: teamPost
    };
})();
