/**
 * Markup for the ANAMIKA confidential-data-flow scrollytelling page.
 *
 * Kept as a raw HTML string rather than JSX for one reason: the diagram is a
 * ~200-line hand-tuned SVG whose value is in the exact coordinates and the
 * per-step `data-*` wiring. Converting every attribute to camelCase JSX would
 * be a large mechanical edit with nothing to gain — nothing here is dynamic,
 * so React never needs to reconcile it.
 *
 * The step choreography (`data-nodes`, `data-paths`, `data-balls`,
 * `data-show`, `data-state`, `data-att-x/y`, `data-trust`) is read back by SpiderFlow, which
 * drives the highlighting from an IntersectionObserver. Colours come from
 * `--sf-*` custom properties defined in SpiderOverview.scss, so the page
 * follows the app's light/dark mode. `data-open-dialog` buttons open the
 * native <dialog> with that id; SpiderFlow wires them by delegation.
 *
 * ── THE SEALED ZONE *IS* THE SECURE ENVIRONMENT ──
 * An earlier revision drew the real deployment topology: a buffer confidential
 * VM in one tier, a processing enclave in another, with an enclave-to-enclave
 * attestation handshake between them. That is accurate, and it is the wrong
 * thing to put in front of a reader who is here to answer one question — can
 * anyone see my data. So the story collapses to a single sealed environment,
 * drawn as one block (`#trustZone`) rather than a boundary with a separate
 * "secure environment" node inside it. The confidential hardware is a property
 * of that block, so it sits inside it as a strip, with no arrow.
 *
 * Nothing here is false — the trust boundary genuinely does wrap the whole
 * thing — it is just told at the altitude the question is asked at. If the
 * internal tiering ever becomes something a reader must know, reintroduce it
 * as a disclosure inside step 08, not as its own beat.
 *
 * The attestation report and the data travel as small file glyphs rather than
 * dots, so the reader can see *what* is moving: the report goes up from the
 * environment to the browser; the dataset is protected in the browser (step
 * 06) and the protected packet then moves down into the environment (step 07).
 * Step 08 shows the de-identification itself on a small record: a scan line
 * passes row by row, masking the identifier and generalising the value.
 *
 * `data-show` lists ids of `.sf-reveal` elements (the protecting packet, the
 * de-identifying record) that are visible only while that step is active.
 * `data-state` lists class tokens put on the <svg> while the step is active,
 * for effects that carry across steps — the packet protected in step 06 is
 * the same one that travels in step 07 (`pack-protecting` → `pack-sent`).
 */
export const SPIDER_FLOW_MARKUP = String.raw`

<header class="hero">
  <p class="eyebrow">Confidential anonymisation</p>
  <h1>Your data is anonymised somewhere <em>no one can see into.</em></h1>
  <p class="lede">You bring a dataset to be anonymised. ANAMIKA transforms it inside a secure environment where the hardware itself guarantees that <strong>no operator — not us, and not even the cloud administrators</strong> — can reach what you sent. This is what the journey looks like.</p>
  <p class="scrollcue">Scroll to follow your data <span>↓</span></p>
</header>

<main class="scrolly" id="scrolly">

  <!-- ── LEFT: PINNED FLOW ── -->
  <div class="sticky-col">
    <div class="diagram-wrap">
      <div class="frame-bar">
        <span class="lbl">anamika · confidential data flow</span>
        <span class="ctr" id="stepCtr">01 / 09</span>
        <span class="dots"><i></i><i></i><i></i></span>
      </div>

      <svg id="flowsvg" viewBox="0 0 760 530" xmlns="http://www.w3.org/2000/svg" role="img"
        aria-label="Data flow diagram. At the top: you and your browser, where your dataset stays. Below, side by side: the secure environment, a sealed block running on confidential hardware where the anonymisation happens, and an optional privacy assistant that sees only a small sample and the column names. The secure environment sends its attestation report up to the browser; the browser protects the dataset and sends the protected packet down into the secure environment; the anonymised result comes back to the browser.">
        <defs>
          <filter id="glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3.5" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <marker id="arr-a" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--brand-orange)" opacity=".8"/>
          </marker>
          <marker id="arr-c" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--coral)" opacity=".8"/>
          </marker>
          <marker id="arr-r" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--rose)" opacity=".8"/>
          </marker>
          <marker id="arr-t" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--teal)" opacity=".8"/>
          </marker>
          <marker id="arr-s" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--sky)" opacity=".8"/>
          </marker>

          <!-- File glyphs, drawn round a local 0,0 so animateMotion centres them on the path -->
          <g id="g-pack-plain">
            <path d="M-9,-11h12l6,6v16h-18z" fill="rgba(45,212,167,.2)" stroke="var(--teal)" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M-5,-3h10M-5,1h10M-5,5h7" stroke="var(--teal)" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <g id="g-pack-protected">
            <path d="M-9,-11h12l6,6v16h-18z" fill="rgba(255,122,89,.2)" stroke="var(--coral)" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M-5,-3h10M-5,1h10M-5,5h7" stroke="var(--coral)" stroke-width="1.6" stroke-dasharray="1.2 2" stroke-linecap="round"/>
            <path d="M6,3l5,2v3.5c0,3-2.2,5-5,5.8c-2.8-.8-5-2.8-5-5.8v-3.5z" fill="var(--coral)" stroke="var(--ink)" stroke-width="1"/>
          </g>
          <g id="g-pack-result">
            <path d="M-9,-11h12l6,6v16h-18z" fill="rgba(244,114,182,.2)" stroke="var(--rose)" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M-5,-3h10M-5,1h10M-5,5h7" stroke="var(--rose)" stroke-width="1.6" stroke-dasharray="1.2 2" stroke-linecap="round"/>
            <path d="M6,3l5,2v3.5c0,3-2.2,5-5,5.8c-2.8-.8-5-2.8-5-5.8v-3.5z" fill="var(--rose)" stroke="var(--ink)" stroke-width="1"/>
          </g>
          <g id="g-report">
            <path d="M-8,-10h10l6,6v14h-16z" fill="rgba(237,131,40,.22)" stroke="var(--brand-orange)" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M-4,-2h7M-4,2h7" stroke="var(--brand-orange)" stroke-width="1.2" stroke-linecap="round"/>
            <circle cx="6" cy="7" r="4.6" fill="var(--brand-orange)"/>
            <path d="M4,7.1l1.4,1.4l2.4-2.6" stroke="var(--ink)" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        </defs>

        <!-- TIER LABEL -->
        <text class="tier-lbl" x="40" y="28">Your device</text>

        <!-- ───────── THE SECURE ENVIRONMENT — one block, see file header ───────── -->
        <rect id="trustZone" class="trust-zone" x="40" y="220" width="360" height="292" rx="18"/>
        <text id="trustLbl" class="zone-title" x="60" y="248">Secure environment</text>
        <text class="zone-sub" x="60" y="263">no one can see inside, not even us</text>

        <!-- ───────── PATHS ───────── -->
        <!-- You -> Browser: the dataset is loaded locally -->
        <path id="p-user-browser" class="fp teal dim" marker-end="url(#arr-t)" d="M160,83 H272"/>
        <!-- Browser -> privacy assistant (a small sample and the column names) -->
        <path id="p-browser-assist" class="fp sky dim" marker-end="url(#arr-s)" d="M492,83 C570,83 600,200 600,324"/>
        <!-- Browser opens a secure channel into the environment -->
        <path id="p-browser-env" class="fp teal dim" marker-end="url(#arr-t)" d="M340,126 C340,170 336,200 332,232"/>
        <!-- The environment's attestation report travels up to the browser -->
        <path id="p-env-report" class="fp amber dim" marker-end="url(#arr-a)" d="M232,306 C232,210 262,150 300,122"/>
        <!-- The protected packet goes down into the environment -->
        <path id="p-browser-data" class="fp coral dim" marker-end="url(#arr-c)" d="M462,100 C462,240 400,288 306,288"/>
        <!-- The result returns to the browser -->
        <path id="p-out-up" class="fp rose dim" marker-end="url(#arr-r)" d="M322,349 C390,345 410,250 410,130"/>

        <!-- attestation label (repositioned per step) -->
        <text id="lbl-att" class="att-lbl svg-hidden" x="0" y="0">attestation report</text>

        <!-- ───────── MOVING THINGS ───────── -->
        <g id="b-user-browser" class="ball"><use href="#g-pack-plain"/><animateMotion dur="1.6s" repeatCount="indefinite"><mpath href="#p-user-browser"/></animateMotion></g>
        <circle id="b-browser-assist" class="ball" r="4.5" fill="var(--sky)" filter="url(#glow)"><animateMotion dur="1.4s" repeatCount="indefinite" rotate="auto"><mpath href="#p-browser-assist"/></animateMotion></circle>
        <circle id="b-browser-env" class="ball" r="5" fill="var(--teal)" filter="url(#glow)"><animateMotion dur="1.2s" repeatCount="indefinite" rotate="auto"><mpath href="#p-browser-env"/></animateMotion></circle>
        <g id="b-env-report" class="ball"><use href="#g-report"/><animateMotion dur="2.2s" repeatCount="indefinite"><mpath href="#p-env-report"/></animateMotion></g>
        <g id="b-out-up" class="ball"><use href="#g-pack-result"/><animateMotion dur="2.2s" repeatCount="indefinite"><mpath href="#p-out-up"/></animateMotion></g>

        <!-- ───────── YOUR DEVICE ───────── -->
        <g id="n-user" class="fo-node" data-col="teal">
          <foreignObject x="40" y="44" width="120" height="76">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="32" height="32" viewBox="0 0 36 36" fill="none">
                <circle cx="18" cy="12" r="7" fill="rgba(45,212,167,.18)" stroke="rgba(45,212,167,.7)" stroke-width="1.4"/>
                <circle cx="18" cy="12" r="3.5" fill="rgba(45,212,167,.5)"/>
                <path d="M5 32c0-7 5.4-12 13-12s13 5 13 12" fill="rgba(45,212,167,.15)" stroke="rgba(45,212,167,.6)" stroke-width="1.4" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">You</div><div class="ns">bring a dataset</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-browser" class="fo-node" data-col="teal">
          <foreignObject x="272" y="40" width="220" height="86">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="34" height="34" viewBox="0 0 36 36" fill="none">
                <rect x="3" y="7" width="30" height="20" rx="3" fill="rgba(45,212,167,.12)" stroke="rgba(45,212,167,.65)" stroke-width="1.4"/>
                <path d="M12 12h12M12 16h12M12 20h8" stroke="rgba(45,212,167,.9)" stroke-width="1.4" stroke-linecap="round"/>
                <path d="M1 27h34l-3 5H4z" fill="rgba(45,212,167,.2)" stroke="rgba(45,212,167,.4)" stroke-width="1.1"/>
              </svg></div>
              <div class="nt">Your browser</div><div class="ns">your dataset stays here</div>
            </div>
          </foreignObject>
        </g>

        <!-- The dataset, inside the browser card. Step 06 protects it once and it
             stays protected; step 07 moves this same packet into the environment.
             The move is two CSS transitions, X eased in and Y eased out, which
             traces a curve (down first, then across) and reverses on scroll-back. -->
        <g id="packG" class="pack sf-reveal" transform="translate(462,84)">
         <g class="pk-x"><g class="pk-y"><g transform="scale(1.3)">
          <path class="pk-body" d="M-9,-11h12l6,6v16h-18z" fill="rgba(45,212,167,.12)" stroke="var(--teal)" stroke-width="1.2" stroke-linejoin="round"/>
          <path class="pk-rows" d="M-5,-3h10M-5,1h10M-5,5h7" stroke="var(--teal)" stroke-width="1.2" stroke-linecap="round"/>
          <path class="pk-scram" d="M-5,-3h10M-5,1h10M-5,5h7" stroke="var(--coral)" stroke-width="1.5" stroke-dasharray="1.2 2" stroke-linecap="round"/>
          <path class="pk-shield" d="M6,3l5,2v3.5c0,3-2.2,5-5,5.8c-2.8-.8-5-2.8-5-5.8v-3.5z" fill="var(--coral)" stroke="var(--ink)" stroke-width="1"/>
         </g></g></g>
        </g>
        <text id="packLbl" class="pack-lbl sf-reveal" x="462" y="142" text-anchor="middle">protecting</text>

        <!-- ───────── PRIVACY ASSISTANT — beside the environment, outside it ───────── -->
        <g id="n-assist" class="fo-node" data-col="sky">
          <foreignObject x="520" y="326" width="160" height="80">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="30" height="30" viewBox="0 0 30 30" fill="none">
                <rect x="4" y="7" width="22" height="17" rx="4" fill="rgba(56,189,248,.1)" stroke="rgba(56,189,248,.55)" stroke-width="1.3"/>
                <circle cx="11" cy="15" r="1.7" fill="var(--sky)"/>
                <circle cx="19" cy="15" r="1.7" fill="var(--sky)"/>
                <path d="M15 7V3" stroke="rgba(56,189,248,.7)" stroke-width="1.2" stroke-linecap="round"/>
                <circle cx="15" cy="2.6" r="1.4" fill="rgba(56,189,248,.75)"/>
              </svg></div>
              <div class="nt">Privacy assistant</div><div class="ns">sample + column names · optional</div>
            </div>
          </foreignObject>
        </g>

        <!-- ───────── INSIDE THE SECURE ENVIRONMENT ───────── -->
        <g id="n-deid" class="fo-node" data-col="violet">
          <foreignObject x="64" y="310" width="258" height="78">
            <!-- left padding keeps the record (step 08) clear of the centred label -->
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc" style="padding-left:96px;">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(157,140,255,.1)" stroke="rgba(157,140,255,.5)" stroke-width="1.2"/>
                <circle cx="10" cy="11" r="2.4" fill="rgba(157,140,255,.55)"/>
                <rect x="15" y="9" width="9" height="1.8" rx=".9" fill="rgba(157,140,255,.4)"/>
                <rect x="15" y="12.4" width="6" height="1.8" rx=".9" fill="rgba(157,140,255,.4)"/>
                <path d="M6 18h18M6 21.5h12" stroke="rgba(157,140,255,.5)" stroke-width="1.4" stroke-linecap="round"/>
                <path d="M7.5 10l5 3" stroke="var(--violet)" stroke-width="1.2" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">De-identify</div><div class="ns">k-anon · DP · masking</div>
            </div>
          </foreignObject>
        </g>

        <!-- A record being de-identified inside the De-identify card (step 08): identifier masked, value generalised, row by row -->
        <g id="deidG" class="dx sf-reveal" transform="translate(82,322)">
          <rect class="dx-frame" x="-6" y="-6" width="76" height="66" rx="6"/>
          <g class="dx-row r0">
            <rect class="dx-name" x="0" y="0" width="30" height="12" rx="2"/>
            <g class="dx-mask"><rect x="0" y="0" width="30" height="12" rx="2"/><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="21" cy="6" r="1.6"/></g>
            <rect class="dx-val" x="34" y="0" width="30" height="12" rx="2"/>
          </g>
          <g class="dx-row r1" transform="translate(0,18)">
            <rect class="dx-name" x="0" y="0" width="30" height="12" rx="2"/>
            <g class="dx-mask"><rect x="0" y="0" width="30" height="12" rx="2"/><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="21" cy="6" r="1.6"/></g>
            <rect class="dx-val" x="34" y="0" width="30" height="12" rx="2"/>
          </g>
          <g class="dx-row r2" transform="translate(0,36)">
            <rect class="dx-name" x="0" y="0" width="30" height="12" rx="2"/>
            <g class="dx-mask"><rect x="0" y="0" width="30" height="12" rx="2"/><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="21" cy="6" r="1.6"/></g>
            <rect class="dx-val" x="34" y="0" width="30" height="12" rx="2"/>
          </g>
          <rect class="dx-scan" x="-4" y="0" width="72" height="2" rx="1"/>
        </g>
        <text id="deidLbl" class="dx-lbl sf-reveal" x="114" y="402" text-anchor="middle">de-identifying</text>

        <!-- Confidential hardware: a property of the block, so a strip inside it -->
        <g id="n-hw" class="fo-node" data-col="amber">
          <foreignObject x="58" y="440" width="324" height="54">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc nc-row">
              <div class="ico"><svg width="26" height="26" viewBox="0 0 30 30" fill="none">
                <rect x="7" y="7" width="16" height="16" rx="2.5" fill="rgba(237,131,40,.12)" stroke="rgba(237,131,40,.6)" stroke-width="1.3"/>
                <rect x="11.5" y="11.5" width="7" height="7" rx="1" fill="rgba(237,131,40,.45)"/>
                <g stroke="rgba(237,131,40,.65)" stroke-width="1.2" stroke-linecap="round">
                  <path d="M11 7V3.5M15 7V3.5M19 7V3.5M11 23v3.5M15 23v3.5M19 23v3.5"/>
                  <path d="M7 11H3.5M7 15H3.5M7 19H3.5M23 11h3.5M23 15h3.5M23 19h3.5"/>
                </g>
              </svg></div>
              <div><div class="nt">Runs on confidential hardware</div></div>
            </div>
          </foreignObject>
        </g>

      </svg>

      <div class="legend">
        <span><i style="background:var(--teal)"></i>You &amp; your browser</span>
        <span><i style="background:var(--sky)"></i>Assistant (optional)</span>
        <span><i style="background:var(--violet)"></i>Secure environment</span>
        <span><i style="background:var(--brand-orange)"></i>Attestation report</span>
        <span><i style="background:var(--coral)"></i>Your data, protected</span>
        <span><i style="background:var(--rose)"></i>Your result</span>
      </div>
    </div>
  </div>

  <!-- ── RIGHT: SCROLLING STEPS ── -->
  <div class="steps-col">

    <section class="step" data-step="1"
      data-nodes="n-user n-browser" data-paths="p-user-browser" data-balls="b-user-browser">
      <p class="num">Step 01</p>
      <h2>You choose your dataset</h2>
      <p>You sign in and pick the dataset you want anonymised. It is loaded into <strong>your browser, and it stays there</strong>. Nothing has been uploaded yet.</p>
      <span class="chip">stays in your browser</span>
    </section>

    <section class="step" data-step="2"
      data-nodes="n-browser n-assist" data-paths="p-browser-assist" data-balls="b-browser-assist">
      <p class="num">Step 02</p>
      <h2>Choosing how to anonymise</h2>
      <p>If you want help, the privacy assistant suggests a technique for each column. It receives only <strong>a small sample of rows and the meta data</strong>. The rest of your dataset is never sent to it.</p>
      <p>This step is optional: <strong>set the options yourself</strong> and nothing is shared at all.</p>
      <span class="chip">optional · sample and column names only</span>
    </section>

    <section class="step" data-step="3"
      data-nodes="n-browser" data-paths="p-browser-env" data-balls="b-browser-env" data-trust="1">
      <p class="num">Step 03</p>
      <h2>A secure channel opens</h2>
      <p>Your browser connects to the <strong>secure environment</strong>, the sealed space where the anonymisation will happen.</p>
    </section>

    <section class="step" data-step="4"
      data-nodes="n-hw" data-trust="1">
      <p class="num">Step 04</p>
      <h2>Nothing is taken on trust</h2>
      <p>You don't have to take our word for anything, or the cloud provider's. Everything about the secure environment, including the <strong>confidential hardware</strong> it runs on, is <strong>checked against a report</strong> before a single row is sent.</p>
    </section>

    <section class="step" data-step="5"
      data-nodes="n-browser" data-paths="p-env-report" data-balls="b-env-report"
      data-att-x="140" data-att-y="210" data-trust="1">
      <p class="num">Step 05</p>
      <h2>The environment proves what it is</h2>
      <p>The secure environment sends its <strong>attestation report</strong> to your browser. The report is <strong>signed by the hardware itself</strong>, so nobody, including us, can change what it says.</p>
      <p>Your browser checks it automatically and only carries on if every check passes.</p>
      <span class="chip lock">signed by the hardware itself</span>
      <button type="button" class="sf-verify-btn" data-open-dialog="sfChecks">See exactly what your browser checks</button>
    </section>

    <section class="step" data-step="6"
      data-nodes="n-browser" data-show="packG packLbl" data-state="pack-protecting">
      <p class="num">Step 06</p>
      <h2>Protected before it leaves you</h2>
      <p>Your browser protects your data with a one-time <strong>secret</strong>. That secret is sealed so that <strong>only the environment that sent the report</strong> can open it.</p>
      <p>Not us. Not the cloud administrators. Not anyone who intercepts it on the way.</p>
      <span class="chip lock">protected on your device</span>
    </section>

    <section class="step" data-step="7"
      data-nodes="n-browser" data-paths="p-browser-data" data-show="packG" data-state="pack-sent" data-trust="1">
      <p class="num">Step 07</p>
      <h2>The protected data is sent</h2>
      <p>Only protected data crosses the gap. It is <strong>useless to everyone</strong> except the environment that holds the matching secret inside its sealed memory.</p>
    </section>

    <section class="step" data-step="8"
      data-nodes="n-deid" data-show="deidG deidLbl" data-trust="1">
      <p class="num">Step 08</p>
      <h2>De-identified inside</h2>
      <p>Inside the secure environment your data is opened and <strong>de-identified</strong> with the technique you chose: k-anonymity, differential privacy or masking.</p>
      <p>Names and other identifiers are masked, and details that could single someone out are generalised, for example an exact age becomes an age range.</p>
      <span class="chip">happens inside the secure environment</span>
    </section>

    <section class="step" data-step="9"
      data-nodes="n-deid n-browser" data-paths="p-out-up" data-balls="b-out-up" data-trust="1">
      <p class="num">Step 09</p>
      <h2>The anonymised data comes back to you</h2>
      <p>The anonymised result is protected again <strong>with the same secret</strong> and sent back to your browser, which opens it there. It is then <strong>ready for you to view or download.</strong></p>
    </section>

  </div>
</main>

<!-- OUTRO -->
<section class="outro">
  <h2>Start to finish, your data stays <em>yours.</em></h2>
  <p class="sub">Protected in your browser before it leaves you, opened only inside an environment that proved what it is, and returned under the same secret. Never readable by the people running the machines.</p>
  <div class="grid">
    <div class="card"><p class="k">It stays with you</p><p>Your dataset stays in your browser. Only a small sample and the column names go to the assistant, and only if you use it.</p></div>
    <div class="card"><p class="k">It proves itself</p><p>The environment's report is signed by the hardware itself, and your browser checks it before anything is sent.</p></div>
    <div class="card"><p class="k">Nothing on trust</p><p>The hardware and its settings are checked from the report, not taken on our word.</p></div>
    <div class="card"><p class="k">Back under your secret</p><p>The de-identified result returns protected with the same secret, and only your browser opens it.</p></div>
  </div>
  <p class="footer-note">anamika · confidential anonymisation</p>
</section>

<!-- ── WHAT YOUR BROWSER CHECKS (opened from step 05) ──
     Every row is a check the browser really enforces: see
     MAAVerification.tsx, AttestationPolicyValidator.ts and
     fetchFleetKeysThunk.ts. Keep this list in step with them. -->
<dialog id="sfChecks" class="sf-dialog" aria-labelledby="sfChecksTitle">
  <div class="sf-dialog__inner">
    <div class="sf-dialog__head">
      <h3 id="sfChecksTitle">What your browser checks</h3>
      <button type="button" class="sf-dialog__close" data-close-dialog aria-label="Close">×</button>
    </div>
    <p class="sf-dialog__intro">Each time you start, the secure environment produces a fresh attestation report. The processor signs a record of its own state, and that record reaches your browser as a signed token. Your browser checks the fields below. If any check fails, <strong>it stops and nothing is sent.</strong></p>
    <p class="sf-dialog__intro">To see the values for your own session, open <strong>View configuration of secure environment</strong> on the verification screen. The names in brackets are the labels used there.</p>

    <div class="report-card">
      <div class="rc-head"><span>attestation report</span><span class="rc-sig">checked in your browser</span></div>
      <dl>
        <div class="rc-row">
          <dt>signature · iss</dt>
          <dd>
            <div class="rc-val">Must be signed by the expected attestation service, using its published keys</div>
            <div class="rc-why">Proves the report is genuine and that nobody has changed a single field since it was signed.</div>
          </dd>
        </div>
        <div class="rc-row">
          <dt>x-ms-isolation-tee.x-ms-attestation-type <span class="rc-ui">(Hardware)</span></dt>
          <dd>
            <div class="rc-val">Must be sevsnpvm (AMD SEV-SNP)</div>
            <div class="rc-why">Confirms it is a confidential machine, whose memory is encrypted by the processor so the host can't read it.</div>
          </dd>
        </div>
        <div class="rc-row">
          <dt>x-ms-isolation-tee.x-ms-compliance-status <span class="rc-ui">(Compliance)</span></dt>
          <dd>
            <div class="rc-val">Must be azure-compliant-cvm or azure-compliant-uvm</div>
            <div class="rc-why">The hardware and firmware passed the baseline checks for a confidential machine.</div>
          </dd>
        </div>
        <div class="rc-row">
          <dt>x-ms-isolation-tee.x-ms-sevsnpvm-is-debuggable <span class="rc-ui">(Debuggable)</span></dt>
          <dd>
            <div class="rc-val">Must be false</div>
            <div class="rc-why">A debuggable machine would let its host look inside. Your browser refuses one outright.</div>
          </dd>
        </div>
        <div class="rc-row">
          <dt>x-ms-isolation-tee.x-ms-sevsnpvm-launchmeasurement <span class="rc-ui">(Launch measurement)</span></dt>
          <dd>
            <div class="rc-val">Must match the published reference value for this release</div>
            <div class="rc-why">A fingerprint of the exact code the machine started with, so a changed program can't pass. If no reference value is published, this check is skipped.</div>
          </dd>
        </div>
        <div class="rc-row">
          <dt>x-ms-runtime.client-payload."public key" <span class="rc-ui">(Hash of Secure Environment)</span></dt>
          <dd>
            <div class="rc-val">Its SHA-256 fingerprint must match the one the environment advertises</div>
            <div class="rc-why">This is what your secret is sealed to in step 06. Because it sits inside the signed report, only this verified environment can open your data.</div>
          </dd>
        </div>
        <div class="rc-row">
          <dt>exp · nbf <span class="rc-ui">(Expires at)</span></dt>
          <dd>
            <div class="rc-val">The report must still be within its validity window</div>
            <div class="rc-why">Limits how long a captured report could be reused.</div>
          </dd>
        </div>
      </dl>
    </div>
  </div>
</dialog>

`;
