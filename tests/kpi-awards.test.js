'use strict';

/**
 * The month's gift cards (modules/kpi-awards.module.js): twelve $20 cards,
 * 6 Adherence, 2 AHT, 2 Sentiment, 2 Rep Sat, nobody twice, and every winner
 * told why. Made-up names and numbers only.
 */

const { suite } = require('./harness');

function load(t) {
    t.installFakeBrowser();
    const mods = t.loadModule('modules/metric-profiles.module.js');
    t.loadModule('modules/contest.module.js');
    return t.loadModule('modules/kpi-awards.module.js').kpiAwards || mods.kpiAwards;
}

function week(start, end, rows, type) {
    return { metadata: { startDate: start, endDate: end, periodType: type || 'week', uploadedAt: end + 'T18:00:00Z' }, employees: rows };
}

// Always the lowest number: the first name alphabetically with any weight.
const first = () => 0;

suite('kpi awards: a week belongs to the month holding its Thursday', (t) => {
    const awards = load(t);
    const stores = {
        weeklyData: {
            '2026-11-30|2026-12-06': week('2026-11-30', '2026-12-06', []),      // Thursday Dec 3
            '2026-12-28|2027-01-03': week('2026-12-28', '2027-01-03', []),      // Thursday Dec 31
            '2026-11-23|2026-11-29': week('2026-11-23', '2026-11-29', []),      // November
            '2027-01-04|2027-01-10': week('2027-01-04', '2027-01-10', []),      // January
            '2026-12-07|2026-12-09': week('2026-12-07', '2026-12-09', [], 'week-in-progress'),
            '2026-12-01|2026-12-17': week('2026-12-01', '2026-12-17', [], 'month-to-date'),
            '2026-12-01|2026-12-31': week('2026-12-01', '2026-12-31', [], 'month')
        }
    };
    const got = awards.periodsFor(stores, '2026-12').map((p) => p.kind + ' ' + p.start);
    t.equal('two full weeks and the month, nothing partial',
        got.join(', '), 'week 2026-11-30, month 2026-12-01, week 2026-12-28');
});

suite('kpi awards: AHT and Sentiment tickets at the goal, judged as printed', (t) => {
    const awards = load(t);
    const goal = awards.targets('2026-12');
    t.equal('AHT goal from the 2026 table', goal.aht, 426);
    t.equal('Sentiment goal from the 2026 table', goal.sentiment, 88);

    const stores = {
        weeklyData: {
            a: week('2026-12-07', '2026-12-13', [
                { name: 'Pat Lane', aht: 426.4, totalCalls: 80, overallSentiment: 87.96 },  // 426 and 88.0: both count
                { name: 'Sam Reyes', aht: 426.6, totalCalls: 80, overallSentiment: 87.94 }, // 427 and 87.9: neither
                { name: 'Lee Fox', aht: 0, totalCalls: 0, overallSentiment: '' },           // no calls is no win
                { name: 'Off Team', aht: 300, totalCalls: 90, overallSentiment: 95 }
            ])
        }
    };
    const tickets = awards.buildKpiTickets(stores, '2026-12', ['Pat Lane', 'Sam Reyes', 'Lee Fox']);
    t.equal('AHT: only Pat', tickets.aht.map((x) => x.associate).join(','), 'Pat Lane');
    t.equal('Sentiment: only Pat', tickets.sentiment.map((x) => x.associate).join(','), 'Pat Lane');
});

suite('kpi awards: the pools add the contest tickets and keep what earned them', (t) => {
    const awards = load(t);
    t.pinClock('2027-01-05');
    const monthData = { days: {
        '2026-12-01': { 'Pat Lane': { adherence: 95, perfectSurveys: 2 } },
        '2026-12-02': { 'Pat Lane': { adherence: 96 } }
    } };
    const stores = { weeklyData: {
        w1: week('2026-11-30', '2026-12-06', [{ name: 'Pat Lane', aht: 410, totalCalls: 50, overallSentiment: 90 }]),
        w2: week('2026-12-07', '2026-12-13', [{ name: 'Pat Lane', aht: 398, totalCalls: 50, overallSentiment: 92.5 }]),
        m: week('2026-12-01', '2026-12-31', [{ name: 'Pat Lane', aht: 405, totalCalls: 200, overallSentiment: 91 }], 'month')
    } };
    const pools = awards.buildPools(monthData, stores, '2026-12', ['Pat Lane']);
    const a = pools.adherence['Pat Lane'];
    t.equal('adherence: 2 days, 1 week, the month', [a.days, a.weeks, a.month, a.tickets].join(' '), '2 1 true 4');
    t.equal('rep sat: 2 perfect surveys', pools.repSat['Pat Lane'].tickets, 2);
    t.equal('AHT: 2 weeks and the month', pools.aht['Pat Lane'].tickets, 3);
    t.equal('AHT best week is the lowest', pools.aht['Pat Lane'].best, 398);
    t.equal('Sentiment best week is the highest', pools.sentiment['Pat Lane'].best, 92.5);
});

suite('kpi awards: twelve cards, nobody twice, at a real team size', (t) => {
    const awards = load(t);
    const pools = { adherence: {}, aht: {}, sentiment: {}, repSat: {} };
    // 17 people, everyone holding tickets everywhere.
    for (let i = 0; i < 17; i += 1) {
        const name = 'Person ' + String(i).padStart(2, '0');
        ['adherence', 'aht', 'sentiment', 'repSat'].forEach((k) => { pools[k][name] = { tickets: 1 + (i % 5), days: 1, weeks: 0, month: false, surveys: 1, best: null }; });
    }
    for (let run = 0; run < 200; run += 1) {
        const result = awards.drawAwards(pools);
        const names = result.winners.map((w) => w.associate);
        if (names.length !== 12 || new Set(names).size !== 12) { t.equal('run ' + run + ' gave 12 different people', names.length + '/' + new Set(names).size, '12/12'); return; }
    }
    const result = awards.drawAwards(pools, { random: first });
    const count = (k) => result.winners.filter((w) => w.kpi === k).length;
    t.equal('6 adherence, 2 AHT, 2 Sentiment, 2 Rep Sat', [count('adherence'), count('aht'), count('sentiment'), count('repSat')].join(' '), '6 2 2 2');
    t.equal('$240 in all', result.winners.reduce((s, w) => s + w.amount, 0), 240);
});

suite('kpi awards: a KPI prize nobody can win moves to Adherence', (t) => {
    const awards = load(t);
    const one = { tickets: 1, days: 1, weeks: 0, month: false, surveys: 1, best: null };
    const pools = { adherence: {}, aht: { 'Only Aht': one }, sentiment: {}, repSat: {} };
    for (let i = 0; i < 12; i += 1) pools.adherence['Adh ' + i] = one;
    const result = awards.drawAwards(pools, { random: first });
    t.equal('AHT gave 1, the other 5 KPI cards moved', result.moved, 5);
    t.equal('adherence drew 11', result.winners.filter((w) => w.kpi === 'adherence').length, 11);
    t.equal('nothing left unawarded', result.unawarded, 0);

    const small = awards.drawAwards({ adherence: { 'A': one, 'B': one }, aht: {}, sentiment: {}, repSat: {} }, { random: first });
    t.equal('too few people: the rest is reported, not invented', small.unawarded, 10);
});

suite('kpi awards: more tickets, better odds (tickets squared)', (t) => {
    const awards = load(t);
    const pools = { adherence: {}, aht: { 'Few': { tickets: 1 }, 'Many': { tickets: 3 } }, sentiment: {}, repSat: {} };
    // Weights: Few 1, Many 9. Numbers 0 to 9 are drawn; only 0 is Few.
    const winners = [];
    for (let n = 0; n < 10; n += 1) {
        const r = awards.drawAwards(pools, { random: () => n });
        winners.push(r.winners[0].associate);
    }
    t.equal('Few wins 1 of 10', winners.filter((w) => w === 'Few').length, 1);
});

suite('kpi awards: a redraw skips every current winner and the one it replaces', (t) => {
    const awards = load(t);
    const one = { tickets: 1 };
    const pools = { adherence: {}, aht: { 'A': one, 'B': one, 'C': one }, sentiment: {}, repSat: {} };
    const winners = [{ associate: 'A', kpi: 'aht', label: 'AHT', amount: 20 }, { associate: 'B', kpi: 'aht', label: 'AHT', amount: 20 }];
    t.equal('only C is left', awards.redrawOne(pools, winners, 0, { random: first }).associate, 'C');
    t.equal('nobody left gives null', awards.redrawOne(pools, winners, 0, { exclude: ['C'], random: first }), null);
});

suite('kpi awards: the winner is told why, praise first, no dashes, two emojis at most', (t) => {
    const awards = load(t);
    const msg = (kpi, label, earned) => awards.winnerMessage({ associate: 'Pat Lane', kpi, label, amount: 20, earned }, '2026-12', () => 'Pat');

    const adh = msg('adherence', 'Adherence', { tickets: 18, days: 14, weeks: 3, month: true });
    t.equal('adherence message', adh,
        'Hi Pat, thank you for a great December! 🎉 You won a $20 gift card in our Adherence drawing. '
        + 'Your adherence was 93% or better on 14 days, for 3 full weeks and for all of December, which earned you 18 tickets. '
        + 'That work makes a real difference for our customers and the team. Keep it up!');
    t.check('AHT says the goal and best week',
        msg('aht', 'AHT', { tickets: 3, weeks: 2, month: true, best: 398 }).includes('handle time at 426 seconds or under in 2 weeks and for all of December, with your best week at 398 seconds'));
    t.check('Sentiment says the goal',
        msg('sentiment', 'Sentiment', { tickets: 1, weeks: 1, month: false, best: 90 }).includes('sentiment was 88% or better in 1 week, with your best week at 90.0%'));
    t.check('Rep Sat counts perfect surveys',
        msg('repSat', 'Rep Sat', { tickets: 1, surveys: 1 }).includes('Customers gave you 1 perfect survey, which earned you 1 ticket.'));

    const post = awards.teamPost([
        { associate: 'Pat Lane', kpi: 'aht', label: 'AHT', amount: 20, earned: { tickets: 1, weeks: 1 } },
        { associate: 'Sam Reyes', kpi: 'adherence', label: 'Adherence', amount: 20, earned: { tickets: 2, days: 2 } }
    ], '2026-12');
    t.check('post lists Adherence before AHT', post.indexOf('Adherence:') < post.indexOf('AHT:'));
    const all = adh + post;
    t.check('no em or en dashes', !/[–—―]/.test(all));
    const emojis = (s) => (s.match(/\p{Extended_Pictographic}/gu) || []).length;
    t.check('message has at most 2 emojis', emojis(adh) <= 2);
    t.check('post has at most 2 emojis', emojis(post) <= 2);
    t.check('no reliability or hours', !/reliab|hours/i.test(all));
});
