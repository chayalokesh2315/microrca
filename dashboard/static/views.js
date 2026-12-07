/* Pages: Home, Incidents, Incident (investigation), Code, Settings and health. Every value goes in as text. */
(function () {
  const { h, api, ago, clock, plural, faultName } = RCA;
  const V = (RCA.views = {});
  const enc = encodeURIComponent;
  const SIGNALS = { metrics: "Metrics", logs: "Logs", traces: "Traces", api: "API responses" };

  const noticeFor = (n) => h("div", { class: "notice " + n.level },
    h("strong", null, n.title), RCA.rich(n.detail), n.fix ? h("div", { class: "hint" }, RCA.rich(n.fix)) : null,
    n.route ? h("a", { href: n.route }, "Open settings") : null);
  const confChip = (c) => h("span", { class: "chip " + (c === "high" ? "ok" : c === "low" ? "affected" : ""), title: "How far ahead the top suspect is of the runner-up. A rule of thumb, not a probability." }, c ? c + " confidence" : "");
  const statusChip = (s) => h("span", { class: "chip " + (s === "open" ? "origin" : s === "resolved" ? "ok" : "info") }, s);
  const empty = (...kids) => h("div", { class: "empty" }, kids);

  // ---------------------------------------------------------------- Home
  V.home = async function home(root) {
    root.replaceChildren(RCA.skeleton());
    let ov;
    try { ov = await api("/api/overview"); } catch (e) { root.replaceChildren(RCA.errorBox(e, () => V.home(root))); return; }
    const active = ov.recent.find((i) => i.status === "open");
    const mon = ov.monitor;
    const toggle = async (action) => {
      try { await api("/api/monitor", { action }); RCA.toast(action === "start" ? "Monitoring started." : "Monitoring paused."); } catch (e) { RCA.toast(e.message, "error"); }
      V.home(root);
    };
    let verdict;
    if (active) {
      verdict = h("section", { class: "verdict hit" },
        h("h1", null, active.top + " is the most likely cause of the incident detected " + ago(active.time) + "."),
        h("p", null, "It looks like " + faultName(active.fault).toLowerCase() + ". ", confChip(active.confidence)),
        h("div", { class: "row" }, h("a", { class: "btn", href: "#/incidents/" + active.id }, "Investigate"),
          h("a", { class: "btn quiet", href: "#/incidents" }, "All incidents")));
    } else if (ov.source) {
      const running = mon && mon.running;
      verdict = h("section", { class: "verdict" },
        h("h1", null, running ? "Nothing is broken right now." : "Monitoring is paused."),
        h("p", null, running
          ? "Watching " + ov.source + " every " + mon.interval + " s. The current level is " + mon.level + "; an incident starts at " + mon.threshold + "."
          : "Faults in " + ov.source + " will not be detected until you start monitoring."),
        h("div", { class: "row" }, running
          ? h("button", { class: "quiet", onclick: () => toggle("stop") }, "Pause monitoring")
          : h("button", { onclick: () => toggle("start") }, "Start monitoring")));
    } else {
      verdict = h("section", { class: "verdict" },
        h("h1", null, "Not watching anything yet."),
        h("p", null, "Connect a telemetry source and incidents will appear here as soon as something breaks. Until then you can explore " + plural(ov.recorded, "recorded example") + " with known causes."),
        h("div", { class: "row" }, h("a", { class: "btn", href: "#/incidents?tab=recorded" }, "Explore recorded examples"),
          h("a", { class: "btn quiet", href: "#/settings" }, "How to connect a source")));
    }
    const attention = h("section", null, h("h2", null, "Needs attention"),
      ov.attention.length ? ov.attention.map(noticeFor) : h("p", { class: "hint" }, "Nothing needs attention."),
      ov.setup_open ? h("p", { class: "hint" }, plural(ov.setup_open, "optional integration") + " not set up yet. ", h("a", { href: "#/settings" }, "Review settings")) : null);
    const rows = ov.recent.map((i) => h("tr", { class: "link" },
      h("td", null, ago(i.time)), h("td", null, h("a", { class: "rowlink", href: "#/incidents/" + i.id }, i.top)),
      h("td", null, faultName(i.fault)), h("td", null, confChip(i.confidence)), h("td", null, statusChip(i.status))));
    const recent = h("section", null, h("h2", null, "Recent incidents"),
      rows.length
        ? h("div", { class: "tablewrap" }, h("table", null, h("thead", null, h("tr", null, ["When", "Likely cause", "Problem", "Confidence", "Status"].map((t) => h("th", { scope: "col" }, t)))), h("tbody", null, rows)))
        : empty(h("p", null, "No incidents have been detected yet."),
            h("p", null, "With the demo running, break a service to see one: ", h("code", null, "python -m testbed.inject cpu payment"))));
    const a = ov.accuracy;
    const accuracy = h("section", null, h("h2", null, "How right has it been?"),
      a.rated ? h("p", null, "You rated " + plural(a.rated, "diagnosis", "diagnoses") + ": " + a.correct + " were right, " + a.partial + " partly right, " + (a.rated - a.correct - a.partial) + " wrong.")
        : h("p", null, "Use \"Was this diagnosis right?\" at the bottom of an incident. Your answers are tracked here, so you can see whether to trust it."));
    root.replaceChildren(verdict, attention, recent, accuracy);
  };

  // ---------------------------------------------------------------- Incidents
  V.incidents = async function incidents(root, params) {
    const tab = params.tab === "recorded" ? "recorded" : "auto";
    root.replaceChildren(RCA.skeleton());
    let list;
    try { list = await api("/api/incidents?kind=" + tab); } catch (e) { root.replaceChildren(RCA.errorBox(e, () => V.incidents(root, params))); return; }
    const tabs = h("div", { class: "row" },
      h("a", { class: "btn" + (tab === "auto" ? "" : " quiet"), href: "#/incidents" }, "Detected (" + (tab === "auto" ? list.length : "...") + ")"),
      h("a", { class: "btn" + (tab === "recorded" ? "" : " quiet"), href: "#/incidents?tab=recorded" }, "Recorded examples"));
    const search = h("input", { type: "text", placeholder: "Filter by service or problem", "aria-label": "Filter incidents" });
    const body = h("div", null);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const rows = list.filter((i) => !q || [i.top, i.truth, i.fault, i.status, i.id].join(" ").toLowerCase().includes(q)).map((i) =>
        tab === "auto"
          ? h("tr", { class: "link" }, h("td", null, ago(i.time)), h("td", null, h("a", { class: "rowlink", href: "#/incidents/" + i.id }, i.top)), h("td", null, faultName(i.fault)), h("td", null, confChip(i.confidence)), h("td", null, statusChip(i.status)))
          : h("tr", { class: "link" }, h("td", null, h("a", { class: "rowlink", href: "#/incidents/" + i.id }, i.id)), h("td", null, faultName(i.fault)), h("td", null, i.truth)));
      const heads = tab === "auto" ? ["When", "Likely cause", "Problem", "Confidence", "Status"] : ["Example", "Problem injected", "Actual cause"];
      body.replaceChildren(rows.length
        ? h("div", { class: "tablewrap" }, h("table", null, h("thead", null, h("tr", null, heads.map((t) => h("th", { scope: "col" }, t)))), h("tbody", null, rows)))
        : empty(h("p", null, list.length ? "No incident matches that filter." : tab === "auto" ? "No incidents have been detected yet. They appear here, newest first, when monitoring sees a fault." : "No recorded examples were found in data/.")));
    };
    search.addEventListener("input", draw);
    draw();
    root.replaceChildren(h("h1", null, "Incidents"), h("p", { class: "hint" }, tab === "recorded"
      ? "Recorded examples are testbed runs with a known cause, so you can check the diagnosis against the truth."
      : "Faults the monitor or a webhook picked up, newest first."), h("div", { class: "row" }, tabs, search), body);
  };

  // ---------------------------------------------------------------- Incident (investigation)
  V.incident = async function incident(root, params) {
    const id = params.id, drop = new Set();
    let d, flags, selected;
    const q = () => "id=" + enc(id) + "&drop=" + [...drop].join(",");

    async function load() {
      root.replaceChildren(RCA.skeleton());
      try { [d, flags] = await Promise.all([api("/api/diagnose?" + q()), api("/api/status")]); }
      catch (e) { root.replaceChildren(h("a", { class: "crumb", href: "#/incidents" }, "All incidents"), RCA.errorBox(e, load)); return; }
      if (!selected || !d.names.includes(selected)) selected = d.top;
      draw();
    }

    function draw() {
      const pathBox = h("div", null), mapBox = h("div", { class: "map" }), evBox = h("div", null);
      const select = (name) => { selected = name; drawPath(); drawMap(); drawEvidence(); };
      const drawPath = () => pathBox.replaceChildren(RCA.failurePath(d, selected, select));
      const drawMap = () => mapBox.replaceChildren(RCA.serviceMap(d, selected, select), RCA.legend());
      async function drawEvidence() {
        evBox.replaceChildren(RCA.skeleton());
        let s;
        try { s = await api("/api/series?" + q() + "&service=" + enc(selected)); } catch (e) { evBox.replaceChildren(RCA.errorBox(e, drawEvidence)); return; }
        const card = (c) => h("div", { class: "spark " + (c.unusual ? "hot" : "calm") }, h("h3", null, c.channel), RCA.sparkline(c),
          h("div", { class: "note" }, c.unusual ? "Changed clearly (" + c.strength + "x its normal spread)" : "No clear change"));
        const hot = s.channels.filter((c) => c.unusual), calm = s.channels.filter((c) => !c.unusual);
        evBox.replaceChildren(
          hot.length ? h("div", { class: "sparks" }, hot.map(card)) : h("p", null, selected + " shows no clear change in any signal."),
          calm.length ? h("details", null, h("summary", null, "Show " + plural(calm.length, "signal") + " that did not change"), h("div", { class: "sparks" }, calm.map(card))) : null);
      }

      // what they are encountering
      const errs = d.errors_observed.length
        ? d.errors_observed.map((e) => h("div", { class: "err" },
            h("div", { class: "errpath" }, e.path.map((p, i) => [i ? h("span", { class: "sep" }, "to") : null, h("span", { class: i === 0 ? "first" : "" }, p)])),
            h("p", { class: "msg" }, "\"" + e.error + "\" ", h("span", { class: "hint" }, plural(e.count, "time")))))
        : [d.signals_missing.includes("api")
          ? h("p", { class: "hint" }, "Error details are not available: the API signal is off or was not recorded for this incident.")
          : h("p", null, "No error responses were recorded. This looks like a slowness or resource problem, not failing requests.")];
      const syms = d.symptoms.length
        ? h("div", { class: "tablewrap" }, h("table", null, h("tbody", null, d.symptoms.map((s) => h("tr", null, h("td", null, s.channel), h("td", null, s.change))))))
        : h("p", { class: "hint" }, "No single measurement on " + d.top + " moved clearly. The ranking rests on its callers and dependencies.");

      const first = d.timeline[0], last = d.timeline[d.timeline.length - 1];
      const span = d.timeline.length > 1 && first.seconds != null ? last.seconds - first.seconds : null;
      const spread = d.roots.length > 1
        ? "Several services may have failed at the same time: " + d.roots.join(", ") + "."
        : d.timeline.length > 1 && span !== null && span < 0.5
          ? "All " + d.timeline.length + " services showed the problem at the same moment. That is normal when errors travel up a call chain, so the origin is chosen from the dependency graph, not from timing."
          : d.timeline.length > 1 && span !== null
            ? first.service + " showed the first sign. " + last.service + " followed " + span.toFixed(1) + " s later. Services are in the order their problems began."
            : "Only one service shows a clear problem.";

      // signals used
      const signals = h("div", { class: "row" }, Object.entries(SIGNALS).map(([k, label]) => {
        const off = d.recorded_missing.includes(k);
        const box = h("input", { type: "checkbox", disabled: off, checked: !off && !drop.has(k), onchange: (e) => { e.target.checked ? drop.delete(k) : drop.add(k); load(); } });
        return h("label", { class: "check" }, box, label + (off ? " (not recorded)" : ""));
      }));

      // code
      const code = d.code
        ? d.code.map((c) => h("div", null, h("h3", null, c.service), h("p", { class: "hint" }, c.path ? "Code: " + c.path : "No matching code found in the repository."),
            c.findings.length ? c.findings.map((f) => h("article", { class: "finding" },
              h("span", { class: "chip " + (f.severity === "high" ? "origin" : f.severity === "medium" ? "affected" : "") }, f.severity + (f.relevant ? ", matches this problem" : "")), " ", h("code", null, f.file + ":" + f.line),
              h("p", null, f.message),
              f.explanation ? h("div", { class: "repo-explanation-grid" },
                h("section", { class: "repo-explanation" }, h("h4", null, "What is the issue?"), h("p", null, f.explanation.what)),
                h("section", { class: "repo-explanation" }, h("h4", null, "Why can it happen?"), h("p", null, f.explanation.why)),
                h("section", { class: "repo-explanation repo-remediation" }, h("h4", null, "How to solve it"), h("p", null, f.explanation.fix)),
                h("details", { class: "repo-example" }, h("summary", null, "View safer example"), h("pre", { class: "repo-snippet" }, f.explanation.example))) : null)) : h("p", { class: "hint" }, "No findings."),
            c.commits && c.commits.length ? [h("p", { class: "hint" }, "Recent changes to this code"), c.commits.map((k) => h("div", { class: "commit" }, h("code", null, k.hash), " " + k.time + " " + k.author + ": " + k.subject + (k.recent ? " (within 24 h before the incident)" : "")))] : null))
        : empty(h("p", null, "Link a repository to see suspicious code and recent changes for the suspects."), h("a", { class: "btn quiet", href: "#/repo" }, "Scan a repository"));

      // actions and LLM recovery plan
      const aiBox = h("div", null), recoveryBox = h("div", null);
      const recoveryButton = h("button", { disabled: !flags.ai, title: flags.ai ? "" : "Configure an LLM provider in .env",
        onclick: async () => {
          if (!(await RCA.confirm("Generate an incident-specific recovery plan?", "The incident's metrics, diagnosis, dependency graph and linked repository findings will be sent to your configured LLM provider. Review data before proceeding.", "Generate plan"))) return;
          recoveryButton.disabled = true; recoveryButton.textContent = "Investigating...";
          recoveryBox.replaceChildren(h("p", { class: "hint" }, "The LLM is analysing the incident evidence and preparing recovery options..."));
          try {
            const result = await api("/api/ai-recovery", { id, drop: [...drop] });
            const inv = result.investigation, plan = result.plan;
            const actions = (plan.actions || []).map((a) => h("article", { class: "finding" },
              h("span", { class: "chip" }, a.phase || "recovery"), h("strong", null, a.title),
              h("p", null, a.action), h("p", { class: "hint" }, a.why || "No rationale supplied."),
              h("p", { class: "hint" }, "Risk: " + (a.risk || "unspecified") + (a.rollback ? " · Rollback: " + a.rollback : "")),
              h("div", { class: "row" },
                h("button", { class: "quiet", onclick: async () => { try { const updated = await api("/api/recovery/approve", { id, action_id: a.id, approved: true }); a.status = (updated.actions.find(x => x.id === a.id) || {}).status; drawRecoveryStatus(); } catch (e) { RCA.toast(e.message, "error"); } } }, "Approve for manual execution"),
                h("button", { class: "quiet", onclick: async () => { try { const updated = await api("/api/recovery/approve", { id, action_id: a.id, approved: false }); a.status = (updated.actions.find(x => x.id === a.id) || {}).status; drawRecoveryStatus(); } catch (e) { RCA.toast(e.message, "error"); } } }, "Reject")),
              h("p", { class: "hint action-status" }, "Status: " + a.status)));
            function drawRecoveryStatus() { recoveryBox.querySelectorAll(".action-status").forEach((el, i) => { if (plan.actions[i]) el.textContent = "Status: " + plan.actions[i].status; }); }
            recoveryBox.replaceChildren(
              h("h3", null, "LLM investigation"), h("p", null, inv.problem_summary),
              h("p", { class: "hint" }, "Root cause assessment: " + inv.root_cause_assessment.status + " · " + (inv.root_cause_assessment.service || "Not determined") + " · Confidence: " + inv.confidence),
              h("h3", null, "Evidence"), h("ul", null, (inv.evidence || []).map((e) => h("li", null, "[" + e.source + "] " + e.observation + " — " + e.supports))),
              h("h3", null, "Possible underlying causes"), h("ul", null, (inv.hypotheses || []).map((x) => h("li", null, h("strong", null, x.cause), ": " + x.why_plausible + " Test: " + x.how_to_test))),
              h("h3", null, "Recovery plan"), actions.length ? actions : h("p", null, "No recovery actions were returned."),
              h("h3", null, "Prevention"), h("ul", null, (inv.prevention || []).map((x) => h("li", null, x))),
              h("h3", null, "Verify recovery"), h("ul", null, (inv.verification || []).map((x) => h("li", null, x))),
              h("p", { class: "hint" }, "Safety: approval records your review only. This build does not execute commands or change production systems."));
          } catch (e) { recoveryBox.replaceChildren(RCA.errorBox(e)); }
          finally { recoveryButton.disabled = false; recoveryButton.textContent = "Regenerate recovery plan"; }
        } }, "Generate AI recovery plan");
      const verificationFields = ["latency", "error_rate", "cpu"].map((key) => {
        const before = h("input", { type: "number", min: "0", step: "any", placeholder: "Before " + key, "aria-label": "Before " + key });
        const after = h("input", { type: "number", min: "0", step: "any", placeholder: "After " + key, "aria-label": "After " + key });
        return { key, before, after };
      });
      const verificationResult = h("div", null);
      const verifyButton = h("button", { class: "quiet", onclick: async () => {
        const before = {}, after = {};
        verificationFields.forEach((f) => { if (f.before.value !== "" && f.after.value !== "") { before[f.key] = Number(f.before.value); after[f.key] = Number(f.after.value); } });
        try { const result = await api("/api/recovery/verify", { id, before, after }); verificationResult.replaceChildren(h("p", null, "Verification: " + result.status.replaceAll("_", " ")), h("ul", null, result.checks.map((c) => h("li", null, c.signal + ": " + c.status + (c.before != null ? " (" + c.before + " → " + c.after + ")" : "")))), h("p", { class: "hint" }, result.note)); }
        catch (e) { verificationResult.replaceChildren(RCA.errorBox(e)); }
      } }, "Compare before and after");
      const verifyPanel = h("div", null, h("p", { class: "hint" }, "Enter comparable measurements from equivalent traffic windows. Use the same units before and after the fix."),
        h("div", { class: "tablewrap" }, h("table", null, h("thead", null, h("tr", null, ["Signal", "Before", "After"].map((x) => h("th", null, x)))),
          h("tbody", null, verificationFields.map((f) => h("tr", null, h("td", null, f.key), h("td", null, f.before), h("td", null, f.after)))))), verifyButton, verificationResult);
      const graphNodes = (d.dependency_analysis && d.dependency_analysis.graph && d.dependency_analysis.graph.nodes) || [];
      const graphPanel = h("div", null, h("p", { class: "hint" }, "Arrows represent caller → dependency. A service's dependents are callers that may be affected if it fails."),
        h("ul", null, graphNodes.map((n) => h("li", null, h("strong", null, n.id), " calls: " + (n.dependencies.join(", ") || "none") + "; callers: " + (n.dependents.join(", ") || "none")))));
      const summary = d.headline + " Started in " + d.top + (d.affected.length ? "; affected: " + d.affected.join(", ") : "") + ".";
      const actions = h("div", { class: "row" },
        h("a", { class: "btn quiet", href: "/api/report?" + q(), download: id + ".md" }, "Download report"),
        h("button", { class: "quiet", onclick: async () => { try { await navigator.clipboard.writeText(summary); RCA.toast("Summary copied."); } catch (e) { RCA.toast("Copying is blocked by the browser. Select the headline and copy it instead.", "error"); } } }, "Copy summary"),
        h("button", { class: "quiet", disabled: !flags.issues, title: flags.issues ? "" : "Set GITHUB_TOKEN and GITHUB_ISSUE_REPO (see Settings)",
          onclick: async () => {
            if (!(await RCA.confirm("Create a GitHub issue?", "The report, including code findings, is posted as a new issue in the configured repository.", "Create issue"))) return;
            try { const r = await api("/api/issue", { id, drop: [...drop] }); RCA.toast("Issue created.", "", { href: r.url, text: "Open it" }); } catch (e) { RCA.toast(e.message, "error"); }
          } }, "Create GitHub issue"),
        h("button", { class: "quiet", disabled: !flags.ai, title: flags.ai ? "" : "Set LLM_PROVIDER and LLM_API_KEY (see Settings)",
          onclick: async () => {
            if (!(await RCA.confirm("Send this report to an AI model?", "The report and any linked code findings are sent to your configured LLM provider. Do not continue if they contain information you may not share.", "Send and explain"))) return;
            aiBox.replaceChildren(h("p", { class: "hint" }, "Asking the model..."));
            try { const r = await api("/api/ai-explain", { id, drop: [...drop] }); aiBox.replaceChildren(h("h3", null, "AI explanation"), h("p", { class: "hint" }, "Check it against the evidence above; it can be wrong."), h("p", null, r.text)); } catch (e) { aiBox.replaceChildren(RCA.errorBox(e)); }
          } }, "Explain with AI"));

      // feedback
      const fbBox = h("div", { class: "feedback" });
      const drawFb = () => {
        const f = d.meta.feedback;
        const send = async (verdict, actual) => { try { d.meta = await api("/api/incident/feedback", { id, verdict, actual }); drawFb(); RCA.toast("Thanks. Your answer is saved."); } catch (e) { RCA.toast(e.message, "error"); } };
        const pick = h("select", { "aria-label": "Which service was the real cause?" }, d.names.map((n) => h("option", { value: n }, n)));
        fbBox.replaceChildren(f
          ? h("p", null, "You rated this diagnosis: " + ({ correct: "right", partial: "partly right", incorrect: "wrong" }[f.verdict]) + (f.actual ? " (real cause: " + f.actual + ")" : "") + ". ", h("button", { class: "quiet", onclick: () => { d.meta.feedback = null; drawFb(); } }, "Change"))
          : h("div", null, h("div", { class: "row" }, h("button", { onclick: () => send("correct") }, "Yes, " + d.top + " was the cause"), h("button", { class: "quiet", onclick: () => send("partial") }, "Partly right")),
              h("div", { class: "row" }, "No, the cause was", pick, h("button", { class: "quiet", onclick: () => send("incorrect", pick.value) }, "Save"))));
      };

      const status = h("select", { "aria-label": "Incident status", onchange: async (e) => { try { d.meta = await api("/api/incident/status", { id, status: e.target.value }); RCA.toast("Marked " + e.target.value + "."); } catch (x) { RCA.toast(x.message, "error"); } } },
        ["open", "acknowledged", "resolved"].map((s) => h("option", { value: s, selected: s === d.meta.status }, s[0].toUpperCase() + s.slice(1))));

      drawPath(); drawMap(); drawEvidence(); drawFb();
      root.replaceChildren(
        h("a", { class: "crumb", href: "#/incidents" }, "All incidents"),
        h("h1", { class: "headline" }, d.headline),
        d.impact ? h("p", { class: "impact" }, d.impact) : null,
        h("div", { class: "meta" }, confChip(d.confidence), h("span", null, faultName(d.fault) + (d.meta.kind === "auto" && d.fault_inferred ? " (guessed from the signals)" : "")),
          h("span", null, d.meta.time ? "Detected " + ago(d.meta.time) + " at " + clock(d.meta.time) : d.meta.kind === "live" ? "Recorded example, actual cause: " + (d.truth || "unknown") : "Simulated example, actual cause: " + (d.truth || "unknown")), h("span", null, id), status),
        h("section", null, h("h2", null, "How it spread"), h("p", null, spread), pathBox),
        h("section", null, h("h2", null, "Dependency graph relationships"), graphPanel),
        h("section", { class: "two" },
          h("div", null, h("h2", null, "Errors the callers received"), errs),
          h("div", null, h("h2", null, "What changed on " + d.top), syms)),
        h("section", null, h("h2", null, "What to check first"), h("p", { class: "hint" }, "Suggestions chosen from the symptoms above. They are not findings."),
          h("ol", { class: "steps" }, d.recommendations.map((r) => h("li", null, r.step, h("span", { class: "why" }, r.why))))),
        h("section", null, h("h2", null, "Evidence for " + selected), h("p", { class: "hint" }, "Select any service in the path or the map to see its signals. Grey band: normal range. Pink area: after the problem began."), evBox),
        h("section", null, h("h2", null, "Service map"), mapBox),
        h("section", null, h("h2", null, "Signals used"), h("p", { class: "hint" }, "Turn a signal off to see whether the diagnosis still holds without it."), signals),
        h("section", null, h("h2", null, "Code to check"), code),
        h("section", null, h("h2", null, "Share or escalate"), actions, aiBox),
        h("section", null, h("h2", null, "LLM-powered investigation and recovery"), h("p", { class: "hint" }, "Generate a context-specific explanation and recovery plan using this incident's dependency graph, signals and repository evidence. The LLM may be wrong; validate each step."), recoveryButton, recoveryBox,
          h("h3", null, "Post-fix verification"), verifyPanel),
        h("section", null, h("h2", null, "Was this diagnosis right?"), fbBox));
    }
    await load();
  };

  // ---------------------------------------------------------------- Repository scan and context-aware AI review
  V.repo = async function repo(root) {
    root.replaceChildren(RCA.skeleton());
    let r;
    try { r = await api("/api/repo"); } catch (e) { root.replaceChildren(RCA.errorBox(e, () => V.repo(root))); return; }
    const out = h("div", null), msg = h("div", { role: "alert" });
    const renderAi = (analysis) => {
      if (!analysis) return null;
      const assessmentLabels = {
        likely_bug: "Likely bug", potential_issue: "Potential issue",
        likely_false_positive: "Possible false positive", needs_context: "Needs more context"
      };
      const panel = h("section", { class: "repo-ai-analysis" },
        h("div", { class: "repo-ai-heading" },
          h("div", null, h("span", { class: "repo-ai-eyebrow" }, "AI code review"),
            h("h4", null, assessmentLabels[analysis.assessment] || "AI assessment")),
          h("span", { class: "chip " + (analysis.confidence === "high" ? "ok" : analysis.confidence === "low" ? "affected" : "") },
            (analysis.confidence || "unknown") + " confidence")),
        h("p", { class: "repo-ai-summary" }, analysis.summary || "No summary returned."),
        h("div", { class: "repo-explanation-grid" },
          h("section", { class: "repo-explanation" }, h("h4", null, "What is wrong in this code?"), h("p", null, analysis.what_is_wrong || "Not provided.")),
          h("section", { class: "repo-explanation" }, h("h4", null, "Why does it happen?"), h("p", null, analysis.why_it_happens || "Not provided.")),
          h("section", { class: "repo-explanation" }, h("h4", null, "Potential impact"), h("p", null, analysis.impact || "Not provided.")),
          h("section", { class: "repo-explanation repo-remediation" }, h("h4", null, "Recommended fix"), h("p", null, analysis.recommended_fix || "Not provided."))),
        analysis.corrected_code ? h("details", { class: "repo-example", open: true },
          h("summary", null, "Suggested corrected code · review before applying"), h("pre", { class: "repo-snippet" }, analysis.corrected_code))
          : h("p", { class: "repo-confidence-note" }, "The model did not produce a code replacement because the available excerpt was not sufficient to do so safely."),
        analysis.tests_to_add && analysis.tests_to_add.length ? h("div", { class: "repo-ai-list" },
          h("h5", null, "Regression tests to add"), h("ul", null, analysis.tests_to_add.map((x) => h("li", null, x)))) : null,
        analysis.assumptions_or_gaps && analysis.assumptions_or_gaps.length ? h("div", { class: "repo-ai-list" },
          h("h5", null, "Assumptions and missing context"), h("ul", null, analysis.assumptions_or_gaps.map((x) => h("li", null, x)))) : null,
        h("p", { class: "repo-confidence-note" }, "Generated by " + (analysis.provider || "the configured LLM") +
          (analysis.model ? " · " + analysis.model : "") + " · " + (analysis.source_excerpt_lines || 0) +
          " source lines reviewed. Treat this as a proposal, not a verified patch. No code was executed or changed."));
      return panel;
    };
    const show = (data) => {
      if (!data || !data.src) {
        out.replaceChildren(empty(h("p", null, "No repository scanned yet. Scan a public GitHub repository to find potential bugs and request AI code reviews.")));
        return;
      }
      const c = data.counts || {};
      const summary = h("div", { class: "repo-summary" },
        h("div", null,
          h("span", { class: "repo-summary-label" }, "Repository scanned"),
          h("strong", { class: "repo-source" }, data.src),
          h("span", { class: "hint" }, plural(data.files || 0, "source file") + " analysed")),
        h("div", { class: "repo-stats", "aria-label": "Finding counts by severity" },
          h("div", { class: "repo-stat high" }, h("strong", null, c.high || 0), h("span", null, "High")),
          h("div", { class: "repo-stat medium" }, h("strong", null, c.medium || 0), h("span", null, "Medium")),
          h("div", { class: "repo-stat low" }, h("strong", null, c.low || 0), h("span", null, "Low"))));
      const findings = data.top.length
        ? h("div", { class: "repo-findings" }, data.top.map((f) => {
            const x = f.explanation || {};
            const aiPanel = h("div", { class: "repo-ai-slot" }, renderAi(f.ai_analysis));
            const aiButton = h("button", { class: "quiet repo-ai-button", disabled: !data.ai_available || Boolean(f.ai_analysis),
              title: f.ai_analysis ? "AI analysis is cached for this scan" : data.ai_available ? "Send the finding and a redacted source excerpt to the configured AI provider" : "Configure an LLM provider in .env to enable AI code review",
              onclick: async () => {
                aiButton.disabled = true; aiButton.textContent = "Analyzing source...";
                aiPanel.replaceChildren(h("div", { class: "notice" }, "Reviewing the flagged code and nearby context with the configured LLM. This may take a little while."));
                try {
                  const result = await api("/api/repo/analyze", { finding_id: f.finding_id });
                  aiPanel.replaceChildren(renderAi(result.analysis));
                  aiButton.textContent = "AI analysis complete";
                } catch (e) {
                  aiPanel.replaceChildren(h("div", { class: "notice error" }, h("strong", null, "AI analysis failed"), e.message));
                  aiButton.disabled = false; aiButton.textContent = "Retry AI analysis";
                }
              } }, f.ai_analysis ? "AI analysis complete" : "Analyze actual code with AI");
            return h("article", { class: "repo-finding" },
              h("div", { class: "repo-finding-top" },
                h("span", { class: "chip " + (f.severity === "high" ? "origin" : f.severity === "medium" ? "affected" : "") }, f.severity),
                h("span", { class: "repo-rule" }, String(f.rule || "Static check").replaceAll("-", " ")),
                h("span", { class: "repo-location" }, f.file + ":" + f.line)),
              h("h3", { class: "repo-finding-title" }, x.title || "Potential issue detected"),
              h("p", { class: "repo-message" }, f.message || "Potential issue detected."),
              h("div", { class: "repo-explanation-grid" },
                h("section", { class: "repo-explanation" }, h("h4", null, "Static rule: what is the issue?"), h("p", null, x.what || f.message || "Review this code pattern.")),
                h("section", { class: "repo-explanation" }, h("h4", null, "Static rule: why can it happen?"), h("p", null, x.why || "Review the surrounding code and runtime context.")),
                h("section", { class: "repo-explanation repo-remediation" }, h("h4", null, "Generic remediation guidance"), h("p", null, x.fix || "Inspect the code path, make a targeted change and add a regression test."))),
              x.example ? h("details", { class: "repo-example" }, h("summary", null, "View generic safer example"), h("pre", { class: "repo-snippet" }, x.example)) : null,
              f.snippet ? h("details", { class: "repo-example" }, h("summary", null, "View flagged source line"), h("pre", { class: "repo-snippet" }, f.snippet)) : null,
              h("div", { class: "repo-ai-actions" }, aiButton,
                h("span", { class: "repo-ai-disclosure" }, data.ai_available
                  ? "On request, a redacted nearby source excerpt is sent to " + (data.ai_provider || "your configured LLM provider") + "."
                  : "AI review is not configured. Set LLM_PROVIDER and its API key in .env, or configure Ollama.")),
              aiPanel,
              h("p", { class: "repo-confidence-note" }, x.confidence_note || "Static-analysis result. Verify the surrounding code before changing it."));
          }))
        : empty(h("p", null, "No findings from the current static checks. This does not prove the code is bug-free."));
      out.replaceChildren(summary, h("div", { class: "repo-results-heading" },
        h("h2", null, "Scan findings"), h("span", { class: "hint" }, data.top.length + " shown · static checks with optional AI review")), findings);
    };
    const url = h("input", { type: "text", placeholder: "https://github.com/owner/repo", "aria-label": "GitHub repository URL" });
    const go = h("button", { onclick: async () => {
      msg.replaceChildren(); go.disabled = true; go.textContent = "Scanning...";
      try { show(await api("/api/repo", { url: url.value })); }
      catch (e) { msg.replaceChildren(h("div", { class: "notice error" }, h("strong", null, "The scan did not run"), e.message,
        h("div", { class: "hint" }, "Use a public repository URL like https://github.com/owner/repo. Git must be installed on the machine running the dashboard."))); }
      finally { go.disabled = false; go.textContent = "Scan repository"; }
    } }, "Scan repository");
    show(r);
    root.replaceChildren(h("h1", null, "Repository"),
      h("p", null, "Scan a public GitHub repository for likely bugs. Static checks identify suspicious patterns; request AI review to understand the actual code, cause, impact and a tailored fix. Repository code is read only and never run."),
      h("div", { class: "row" }, url, go), msg, h("section", null, out));
  };

  // ---------------------------------------------------------------- Settings and health
  V.settings = async function settings(root) {
    root.replaceChildren(RCA.skeleton());
    let s;
    try { s = await api("/api/settings"); } catch (e) { root.replaceChildren(RCA.errorBox(e, () => V.settings(root))); return; }
    const LABEL = { ok: ["Working", "ok"], warn: ["Needs attention", "affected"], error: ["Problem", "origin"], off: ["Not set up", ""] };
    const rows = s.checks.map((c) => h("div", { class: "check-row" },
      h("div", null, h("strong", null, c.title), h("div", null, h("span", { class: "chip " + LABEL[c.state][1] }, LABEL[c.state][0]))),
      h("div", null, RCA.rich(c.detail), c.key === "alerts" && c.state === "ok" ? h("div", { class: "row" }, h("button", { class: "quiet", onclick: async () => { try { await api("/api/test-alert", {}); RCA.toast("Test message sent."); } catch (e) { RCA.toast(e.message, "error"); } } }, "Send a test message")) : null),
      c.fix ? h("div", { class: "fix" }, RCA.rich(c.fix)) : null));
    const log = s.log.length
      ? h("div", { class: "tablewrap" }, h("table", null, h("thead", null, h("tr", null, ["Time", "Level", "Source", "What happened"].map((t) => h("th", { scope: "col" }, t)))),
          h("tbody", null, s.log.map((e) => h("tr", null, h("td", null, clock(e.time)), h("td", null, h("span", { class: "chip " + (e.level === "error" ? "origin" : e.level === "warn" ? "affected" : "") }, e.level)), h("td", null, e.source), h("td", null, e.message + (e.count > 1 ? " (x" + e.count + ")" : "")))))))
      : h("p", { class: "hint" }, "Nothing has gone wrong since the server started.");
    root.replaceChildren(h("h1", null, "Settings"), h("p", null, "Manage integrations and review system diagnostics. Configuration values are read from environment variables or your .env file when the server starts."),
      h("section", null, rows),
      h("section", null, h("h2", null, "Send an alert from another tool"), h("p", null, "Alertmanager, Grafana or a script can start a diagnosis with one request (needs WEBHOOK_TOKEN):"),
        h("pre", { class: "code" }, "curl -X POST " + location.origin + "/api/webhook/alert -H \"Authorization: Bearer <token>\" -H \"Content-Type: application/json\" -d '{\"service\": \"payment\"}'")),
      h("section", null, h("h2", null, "What the dashboard ran into"), log));
  };
})();
