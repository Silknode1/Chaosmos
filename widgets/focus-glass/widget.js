// Focus Glass: 25-minute focus timer. Phases: idle, running, paused, finished.
// State holds the end time while running and the remaining ms while paused.

var MIN = 60000;
var DEFAULT_MS = 25 * MIN;
var DAY = 86400000;

function dayOf(ms) {
  return Math.floor(ms / DAY);
}

// Focus time banked for the day containing `ms`.
function banked(s, ms) {
  return s.dayKey === dayOf(ms) ? s.focusedMs : 0;
}

// Milliseconds of the current session already spent (not yet banked).
function elapsed(s, now) {
  if (s.phase === 'running') return s.totalMs - Math.max(0, Math.min(s.totalMs, s.endsAt - now));
  if (s.phase === 'paused') return s.totalMs - s.remainingMs;
  return 0;
}

function finishedState(s) {
  return {
    phase: 'finished',
    durationMs: s.durationMs,
    totalMs: s.totalMs,
    endsAt: s.endsAt,
    remainingMs: 0,
    focusedMs: banked(s, s.endsAt) + s.totalMs,
    dayKey: dayOf(s.endsAt),
  };
}

// A running state whose end time has passed is finished, even if the
// timeline entry has not been applied yet.
function norm(s, now) {
  if (s.phase === 'running' && now >= s.endsAt) return finishedState(s);
  return s;
}

function bankNow(s, now) {
  return { focusedMs: banked(s, now) + elapsed(s, now), dayKey: dayOf(now) };
}

function fmt(ms) {
  var total = Math.ceil(Math.max(0, ms) / 1000);
  var m = Math.floor(total / 60);
  var sec = total % 60;
  return (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
}

function apply(ctx, changes) {
  var s = norm(ctx.state, ctx.now);
  Object.assign(ctx.state, s, changes);
}

var STATUS = {
  idle: { icon: 'hourglass', text: 'Ready' },
  running: { icon: 'timer', text: 'Focusing' },
  paused: { icon: 'pause-circle', text: 'Paused' },
  finished: { icon: 'check-circle', text: 'Done' },
};

var MAIN = {
  idle: { action: 'start', icon: 'play', text: 'Start' },
  running: { action: 'pause', icon: 'pause', text: 'Pause' },
  paused: { action: 'resume', icon: 'play', text: 'Resume' },
  finished: { action: 'reset', icon: 'arrow-counter-clockwise', text: 'New session' },
};

function button(spec, height, grow) {
  return Button(
    { action: spec.action, args: {}, height: height, minHeight: height, maxWidth: grow ? 'infinity' : undefined },
    HStack({ spacing: 6 }, [Icon({ name: spec.icon, size: 16 }), Text({ font: 'headline' }, spec.text)])
  );
}

function mainButton(v) {
  return button(MAIN[v.phase], 40, true);
}

// Secondary buttons occupy the same slots in every state. Each one does
// something useful in every phase (see the add5 and reset actions).
function addButton() {
  return button({ action: 'add5', icon: 'plus', text: '5 min' }, 32, false);
}

function resetButton() {
  return button({ action: 'reset', icon: 'arrow-counter-clockwise', text: 'Reset' }, 32, false);
}

function timeText(v, size) {
  var props = { accentable: true, monospacedDigit: true, font: { size: size, weight: 'semibold' } };
  if (v.phase === 'running') {
    props.timerInterval = [v.endsAt - v.totalMs, v.endsAt];
    props.countsDown = true;
    return Text(props);
  }
  var ms = v.phase === 'paused' ? v.remainingMs : v.phase === 'finished' ? 0 : v.durationMs;
  return Text(props, fmt(ms));
}

function statusLabel(v) {
  var st = STATUS[v.phase];
  return HStack({ spacing: 4 }, [Icon({ name: st.icon, size: 14 }), Text({ font: 'subheadline' }, st.text)]);
}

function progress(v) {
  if (v.phase === 'running') return Progress({ timerInterval: [v.endsAt - v.totalMs, v.endsAt] });
  var value = v.phase === 'finished' ? 1 : v.phase === 'paused' ? 1 - v.remainingMs / v.totalMs : 0;
  return Progress({ value: value });
}

function root(children) {
  return VStack(
    {
      spacing: 8,
      padding: 20,
      foregroundColor: '#FFFFFF',
      containerBackground: { gradient: ['#1E1B4B', '#0F766E'], startPoint: 'topLeading', endPoint: 'bottomTrailing' },
    },
    children
  );
}

function controls(v) {
  return HStack({ spacing: 8 }, [mainButton(v), addButton(), resetButton()]);
}

widget = {
  layout: 2,

  initialState: {
    phase: 'idle',
    durationMs: DEFAULT_MS,
    totalMs: DEFAULT_MS,
    endsAt: null,
    remainingMs: DEFAULT_MS,
    focusedMs: 0,
    dayKey: 0,
  },

  render: function (ctx) {
    var v = norm(ctx.state, ctx.now);

    if (ctx.family === 'small') {
      return root([statusLabel(v), timeText(v, 34), Spacer(), mainButton(v)]);
    }

    if (ctx.family === 'medium') {
      return root([
        HStack({ spacing: 8 }, [statusLabel(v), Spacer(), timeText(v, 34)]),
        progress(v),
        Spacer(),
        controls(v),
      ]);
    }

    var todayMin = Math.floor((banked(v, ctx.now) + elapsed(v, ctx.now)) / MIN);
    return root([
      statusLabel(v),
      timeText(v, 64),
      progress(v),
      Spacer(),
      HStack({ spacing: 6 }, [Icon({ name: 'target', size: 16 }), Text({ font: 'subheadline' }, todayMin + ' min focused today')]),
      controls(v),
    ]);
  },

  timeline: function (ctx) {
    var s = ctx.state;
    if (s.phase !== 'running' || ctx.now >= s.endsAt) return [];
    return [{ at: s.endsAt, state: finishedState(s) }];
  },

  actions: {
    start: function (ctx) {
      var s = norm(ctx.state, ctx.now);
      var b = bankNow(s, ctx.now);
      apply(ctx, {
        phase: 'running',
        totalMs: s.durationMs,
        endsAt: ctx.now + s.durationMs,
        remainingMs: s.durationMs,
        focusedMs: b.focusedMs,
        dayKey: b.dayKey,
      });
    },

    pause: function (ctx) {
      var s = norm(ctx.state, ctx.now);
      if (s.phase !== 'running') return apply(ctx, {});
      apply(ctx, { phase: 'paused', remainingMs: s.endsAt - ctx.now, endsAt: null });
    },

    resume: function (ctx) {
      var s = norm(ctx.state, ctx.now);
      if (s.phase !== 'paused') return apply(ctx, {});
      apply(ctx, { phase: 'running', endsAt: ctx.now + s.remainingMs });
    },

    // Back to a fresh 25-minute idle timer. Time already spent is kept in
    // today's total.
    reset: function (ctx) {
      var s = norm(ctx.state, ctx.now);
      var b = bankNow(s, ctx.now);
      apply(ctx, {
        phase: 'idle',
        durationMs: DEFAULT_MS,
        totalMs: DEFAULT_MS,
        endsAt: null,
        remainingMs: DEFAULT_MS,
        focusedMs: b.focusedMs,
        dayKey: b.dayKey,
      });
    },

    // Running or paused: five more minutes on the clock. Idle or finished:
    // a longer next session.
    add5: function (ctx) {
      var s = norm(ctx.state, ctx.now);
      if (s.phase === 'running') {
        apply(ctx, { endsAt: s.endsAt + 5 * MIN, totalMs: s.totalMs + 5 * MIN });
      } else if (s.phase === 'paused') {
        apply(ctx, { remainingMs: s.remainingMs + 5 * MIN, totalMs: s.totalMs + 5 * MIN });
      } else {
        var d = s.durationMs + 5 * MIN;
        apply(ctx, { phase: 'idle', durationMs: d, totalMs: d, endsAt: null, remainingMs: d });
      }
    },
  },
};
