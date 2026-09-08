/**
 * Markup for the SPIDEr confidential-data-flow scrollytelling page.
 *
 * Kept as a raw HTML string rather than JSX for one reason: the diagram is a
 * ~200-line hand-tuned SVG whose value is in the exact coordinates and the
 * per-step `data-*` wiring. Converting every attribute to camelCase JSX would
 * be a large mechanical edit with nothing to gain — nothing here is dynamic,
 * so React never needs to reconcile it.
 *
 * The step choreography (`data-nodes`, `data-paths`, `data-balls`,
 * `data-shell`, `data-att-x/y`, `data-trust`) is read back by SpiderOverview,
 * which drives the highlighting from an IntersectionObserver. Colours come
 * from `--sf-*` custom properties defined in SpiderOverview.scss, so the page
 * follows the app's light/dark mode.
 */
export const SPIDER_FLOW_MARKUP = String.raw`

<header class="hero">
  <p class="eyebrow">Confidential anonymisation</p>
  <h1>Your data is anonymised in a secure environment <em>no one can see into.</em></h1>
  <p class="lede">You bring a dataset to be anonymised. SPIDEr transforms it inside sealed hardware where <strong>no operator, and not even the cloud provider,</strong> can read what you sent. Here is the whole journey.</p>
  <p class="scrollcue">Scroll to follow your data <span>↓</span></p>
</header>

<main class="scrolly" id="scrolly">

  <!-- ── LEFT: PINNED TIERED FLOW ── -->
  <div class="sticky-col">
    <div class="diagram-wrap">
      <div class="frame-bar">
        <span class="lbl">spider · confidential data flow</span>
        <span class="ctr" id="stepCtr">01 / 10</span>
        <span class="dots"><i></i><i></i><i></i></span>
      </div>

      <svg id="flowsvg" viewBox="0 0 760 720" xmlns="http://www.w3.org/2000/svg" role="img"
        aria-label="Four-tier data flow. Tier 1: You and your Browser. Tier 2: the buffer confidential secure environment holding an encrypted buffer and a scheduler. Tier 3: the Processing enclave that decrypts, anonymises and re-encrypts your data. Tier 4: the anonymised result you download and open.">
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
        </defs>

        <!-- TRUST ZONE (wraps both secure environments) -->
        <rect id="trustZone" class="trust-zone" x="24" y="150" width="712" height="452" rx="18"/>
        <text id="trustLbl" class="trust-lbl" x="52" y="142">trust boundary · confidential VMs (SEV-SNP)</text>

        <!-- TIER LABELS -->
        <text class="tier-lbl" x="38" y="30">Tier 1 · You</text>
        <text class="tier-lbl tier-mw-lbl" x="60" y="167">Tier 2 · buffer secure environment</text>
        <text class="tier-lbl tier-enc-lbl" x="60" y="377">Tier 3 · Processing secure environment</text>
        <text class="tier-lbl" x="40" y="627">Tier 4 · Your result</text>

        <!-- buffer SHELL -->
        <g id="mwShellG">
          <rect class="mw-shell-fill" x="40" y="180" width="680" height="164" rx="20"/>
          <rect class="mw-shell-outline" x="40" y="180" width="680" height="164" rx="20"/>
        </g>
        <!-- PROCESSING ENCLAVE SHELL -->
        <g id="encShellG">
          <rect class="enc-shell-fill" x="40" y="390" width="680" height="200" rx="20"/>
          <rect class="enc-shell-outline" x="40" y="390" width="680" height="200" rx="20"/>
        </g>

        <!-- ───────── PATHS ───────── -->
        <!-- Tier 1: You -> Browser -->
        <path id="p-user-browser" class="fp teal dim" d="M184,82 H326"/>
        <!-- buffer attests the Browser -->
        <path id="p-mw-attest" class="fp amber dim" marker-end="url(#arr-a)" d="M452,192 C520,158 494,120 452,120"/>
        <!-- Browser uploads encrypted data into the buffer -->
        <path id="p-browser-mw" class="fp coral dim" marker-end="url(#arr-c)" d="M392,120 C356,148 372,168 396,190"/>
        <!-- buffer internal: hub -> buffer, hub -> scheduler -->
        <path id="p-mw-buffer" class="fp coral dim" d="M406,244 C318,258 214,262 162,266"/>
        <path id="p-mw-sched"  class="fp coral dim" d="M406,244 C500,258 566,262 614,266"/>
        <!-- secure environment-to-secure environment: buffer attests + hands the key to the enclave -->
        <path id="p-mw-enc" class="fp amber dim" marker-end="url(#arr-a)" d="M406,282 C448,326 366,356 406,398"/>
        <!-- Enclave internal: hub -> decrypt, anonymise, encrypt-output -->
        <path id="p-enc-dec"  class="fp violet dim" d="M406,446 C298,476 172,494 122,506"/>
        <path id="p-enc-anon" class="fp violet dim" d="M406,446 C356,474 300,492 284,506"/>
        <path id="p-enc-out"  class="fp sky dim"    d="M406,446 C452,474 452,492 436,506"/>
        <!-- Cleanup + return to you -->
        <path id="p-out-clean" class="fp rose dim" d="M494,543 H540"/>
        <path id="p-out-dl" class="fp rose dim" marker-end="url(#arr-r)" d="M436,580 C436,606 420,624 406,638"/>

        <!-- attestation label (shared, repositioned per step) -->
        <text id="lbl-att" class="att-lbl svg-hidden" x="0" y="0">attestation</text>

        <!-- ───────── ANIMATED BALLS ───────── -->
        <circle id="b-user-browser" class="ball" r="5" fill="var(--teal)" filter="url(#glow)"><animateMotion dur="1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-user-browser"/></animateMotion></circle>
        <circle id="b-mw-attest" class="ball" r="5" fill="var(--brand-orange)" filter="url(#glow)"><animateMotion dur="1.2s" repeatCount="indefinite" rotate="auto"><mpath href="#p-mw-attest"/></animateMotion></circle>
        <circle id="b-browser-mw" class="ball" r="5" fill="var(--coral)" filter="url(#glow)"><animateMotion dur="1.2s" repeatCount="indefinite" rotate="auto"><mpath href="#p-browser-mw"/></animateMotion></circle>
        <circle id="b-mw-buffer" class="ball" r="4.5" fill="var(--coral)" filter="url(#glow)"><animateMotion dur=".95s" repeatCount="indefinite" rotate="auto"><mpath href="#p-mw-buffer"/></animateMotion></circle>
        <circle id="b-mw-sched" class="ball" r="4.5" fill="var(--coral)" filter="url(#glow)"><animateMotion dur=".95s" repeatCount="indefinite" rotate="auto"><mpath href="#p-mw-sched"/></animateMotion></circle>
        <circle id="b-mw-enc" class="ball" r="5" fill="var(--brand-orange)" filter="url(#glow)"><animateMotion dur="1.15s" repeatCount="indefinite" rotate="auto"><mpath href="#p-mw-enc"/></animateMotion></circle>
        <circle id="b-enc-dec" class="ball" r="4.5" fill="var(--violet)" filter="url(#glow)"><animateMotion dur="1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-enc-dec"/></animateMotion></circle>
        <circle id="b-enc-anon" class="ball" r="4.5" fill="var(--violet)" filter="url(#glow)"><animateMotion dur=".95s" repeatCount="indefinite" rotate="auto"><mpath href="#p-enc-anon"/></animateMotion></circle>
        <circle id="b-enc-out" class="ball" r="4.5" fill="var(--sky)" filter="url(#glow)"><animateMotion dur=".95s" repeatCount="indefinite" rotate="auto"><mpath href="#p-enc-out"/></animateMotion></circle>
        <circle id="b-out-clean" class="ball" r="4.5" fill="var(--rose)" filter="url(#glow)"><animateMotion dur=".9s" repeatCount="indefinite" rotate="auto"><mpath href="#p-out-clean"/></animateMotion></circle>
        <circle id="b-out-dl" class="ball" r="5" fill="var(--rose)" filter="url(#glow)"><animateMotion dur="1.1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-out-dl"/></animateMotion></circle>

        <!-- ───────── TIER 1 NODES ───────── -->
        <g id="n-user" class="fo-node" data-col="teal">
          <foreignObject x="60" y="44" width="124" height="76">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="34" height="34" viewBox="0 0 36 36" fill="none">
                <circle cx="18" cy="12" r="7" fill="rgba(45,212,167,.18)" stroke="rgba(45,212,167,.7)" stroke-width="1.4"/>
                <circle cx="18" cy="12" r="3.5" fill="rgba(45,212,167,.5)"/>
                <path d="M5 32c0-7 5.4-12 13-12s13 5 13 12" fill="rgba(45,212,167,.15)" stroke="rgba(45,212,167,.6)" stroke-width="1.4" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">You</div><div class="ns">bring a dataset</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-browser" class="fo-node" data-col="teal">
          <foreignObject x="326" y="44" width="180" height="76">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="34" height="34" viewBox="0 0 36 36" fill="none">
                <rect x="3" y="7" width="30" height="20" rx="3" fill="rgba(45,212,167,.12)" stroke="rgba(45,212,167,.65)" stroke-width="1.4"/>
                <rect x="13" y="13" width="10" height="8" rx="1.5" fill="rgba(45,212,167,.4)" stroke="rgba(45,212,167,.9)" stroke-width="1"/>
                <path d="M15 13v-2a3 3 0 0 1 6 0v2" stroke="rgba(45,212,167,.9)" stroke-width="1.2" fill="none" stroke-linecap="round"/>
                <circle cx="18" cy="16.8" r="1" fill="var(--teal)"/>
                <path d="M1 27h34l-3 5H4z" fill="rgba(45,212,167,.2)" stroke="rgba(45,212,167,.4)" stroke-width="1.1"/>
              </svg></div>
              <div class="nt">Your Browser</div><div class="ns">encrypts before sending</div>
            </div>
          </foreignObject>
        </g>

        <!-- ───────── buffer secure environment NODES ───────── -->
        <g id="n-mw" class="fo-node" data-col="coral">
          <foreignObject x="316" y="192" width="180" height="88">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc" style="border-radius:16px;padding:9px 10px 8px;">
              <div class="ico"><svg width="42" height="42" viewBox="0 0 38 38" fill="none">
                <rect x="3" y="3" width="32" height="32" rx="6" fill="rgba(255,122,89,.12)" stroke="rgba(255,122,89,.6)" stroke-width="1.5"/>
                <circle cx="19" cy="19" r="9" fill="rgba(255,122,89,.1)" stroke="rgba(255,122,89,.5)" stroke-width="1.2"/>
                <rect x="14" y="18" width="10" height="8" rx="1.6" fill="rgba(255,122,89,.35)" stroke="rgba(255,122,89,.8)" stroke-width="1"/>
                <path d="M16 18v-2.2a3 3 0 0 1 6 0V18" stroke="rgba(255,122,89,.85)" stroke-width="1.2" fill="none" stroke-linecap="round"/>
                <circle cx="19" cy="22" r="1.4" fill="var(--coral)"/>
              </svg></div>
              <div class="nt" style="font-size:12.5px;">Buffer secure environment</div>
              <div class="ns" style="font-size:7.6px;">holds only ciphertext</div>
            </div>
          </foreignObject>
        </g>
        <circle id="mwHub" cx="406" cy="244" r="3" fill="var(--coral)" opacity="0"/>

        <g id="n-buffer" class="fo-node" data-col="coral">
          <foreignObject x="92" y="266" width="124" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="3" y="6" width="24" height="18" rx="2.5" fill="rgba(255,122,89,.1)" stroke="rgba(255,122,89,.55)" stroke-width="1.3"/>
                <path d="M3 11h24M3 16h24M3 21h24" stroke="rgba(255,122,89,.5)" stroke-width="1" stroke-linecap="round"/>
                <circle cx="7" cy="8.5" r="1" fill="var(--coral)"/>
              </svg></div>
              <div class="nt">Encrypted buffer</div><div class="ns">unreadable at rest</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-sched" class="fo-node" data-col="coral">
          <foreignObject x="548" y="266" width="140" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(255,122,89,.1)" stroke="rgba(255,122,89,.55)" stroke-width="1.3"/>
                <circle cx="15" cy="15" r="8" fill="none" stroke="rgba(255,122,89,.6)" stroke-width="1.2"/>
                <path d="M15 9v6l4 3" stroke="var(--coral)" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
              </svg></div>
              <div class="nt">Scheduler</div><div class="ns">picks a free secure environment</div>
            </div>
          </foreignObject>
        </g>

        <!-- ───────── PROCESSING ENCLAVE NODES ───────── -->
        <g id="n-enc" class="fo-node" data-col="violet">
          <foreignObject x="316" y="398" width="180" height="88">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc" style="border-radius:16px;padding:9px 10px 8px;">
              <div class="ico"><svg width="42" height="42" viewBox="0 0 38 38" fill="none">
                <rect x="3" y="3" width="32" height="32" rx="6" fill="rgba(157,140,255,.12)" stroke="rgba(157,140,255,.6)" stroke-width="1.5"/>
                <circle cx="19" cy="19" r="9" fill="rgba(157,140,255,.1)" stroke="rgba(157,140,255,.5)" stroke-width="1.2"/>
                <circle cx="19" cy="19" r="5" fill="rgba(157,140,255,.25)" stroke="rgba(157,140,255,.65)" stroke-width="1.1"/>
                <circle cx="19" cy="19" r="2" fill="var(--violet)"/>
                <circle cx="7" cy="9" r="1.2" fill="rgba(157,140,255,.5)"/>
                <circle cx="31" cy="9" r="1.2" fill="rgba(157,140,255,.5)"/>
              </svg></div>
              <div class="nt" style="font-size:12.5px;">Processing secure environment</div>
              <div class="ns" style="font-size:7.6px;">where the work happens</div>
            </div>
          </foreignObject>
        </g>
        <circle id="encHub" cx="406" cy="446" r="3" fill="var(--violet)" opacity="0"/>

        <g id="n-dec" class="fo-node" data-col="violet">
          <foreignObject x="56" y="506" width="120" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(157,140,255,.1)" stroke="rgba(157,140,255,.5)" stroke-width="1.2"/>
                <rect x="8" y="14" width="14" height="10" rx="2.5" fill="rgba(157,140,255,.32)" stroke="rgba(157,140,255,.7)" stroke-width="1"/>
                <path d="M11 14v-3.5a4 4 0 0 1 8 0V13" stroke="rgba(157,140,255,.75)" stroke-width="1.3" fill="none" stroke-linecap="round"/>
                <circle cx="15" cy="19.5" r="1.7" fill="var(--violet)"/>
              </svg></div>
              <div class="nt">Decrypt</div><div class="ns">inside only</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-anon" class="fo-node" data-col="violet">
          <foreignObject x="210" y="506" width="148" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(157,140,255,.1)" stroke="rgba(157,140,255,.5)" stroke-width="1.2"/>
                <circle cx="10" cy="11" r="2.4" fill="rgba(157,140,255,.55)"/>
                <rect x="15" y="9" width="9" height="1.8" rx=".9" fill="rgba(157,140,255,.4)"/>
                <rect x="15" y="12.4" width="6" height="1.8" rx=".9" fill="rgba(157,140,255,.4)"/>
                <path d="M6 18h18M6 21.5h12" stroke="rgba(157,140,255,.5)" stroke-width="1.4" stroke-linecap="round"/>
                <path d="M7.5 10l5 3" stroke="var(--violet)" stroke-width="1.2" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">Anonymise</div><div class="ns">k-anon · DP · redact</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-out" class="fo-node" data-col="sky">
          <foreignObject x="372" y="506" width="122" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(56,189,248,.1)" stroke="rgba(56,189,248,.5)" stroke-width="1.2"/>
                <rect x="8" y="14" width="14" height="10" rx="2.5" fill="rgba(56,189,248,.32)" stroke="rgba(56,189,248,.7)" stroke-width="1"/>
                <path d="M11 14v-3.5a4 4 0 0 1 8 0V14" stroke="rgba(56,189,248,.75)" stroke-width="1.3" fill="none" stroke-linecap="round"/>
                <circle cx="15" cy="19.5" r="1.7" fill="var(--sky)"/>
              </svg></div>
              <div class="nt">Re-encrypt</div><div class="ns">locked to you</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-clean" class="fo-node" data-col="rose">
          <foreignObject x="540" y="506" width="150" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                <rect x="2" y="2" width="24" height="24" rx="5" fill="rgba(244,114,182,.1)" stroke="rgba(244,114,182,.5)" stroke-width="1.2"/>
                <path d="M8 10h12" stroke="rgba(244,114,182,.8)" stroke-width="1.3" stroke-linecap="round"/>
                <path d="M10 10l1 12h6l1-12" fill="rgba(244,114,182,.18)" stroke="rgba(244,114,182,.65)" stroke-width="1" stroke-linejoin="round"/>
                <path d="M11 7h6l1 3h-8z" fill="rgba(244,114,182,.28)" stroke="rgba(244,114,182,.65)" stroke-width="1" stroke-linejoin="round"/>
                <path d="M12 14v5M16 14v5" stroke="var(--rose)" stroke-width="1.1" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">secure environment wiped</div><div class="ns">keys &amp; data gone</div>
            </div>
          </foreignObject>
        </g>

        <!-- ───────── TIER 4 NODE ───────── -->
        <g id="n-download" class="fo-node" data-col="rose">
          <foreignObject x="316" y="638" width="180" height="58">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc" style="flex-direction:row;gap:10px;padding:8px 14px;border-radius:14px;">
              <div class="ico"><svg width="30" height="30" viewBox="0 0 30 30" fill="none">
                <path d="M15 4v13" stroke="rgba(244,114,182,.9)" stroke-width="1.6" stroke-linecap="round"/>
                <path d="M9 12l6 6 6-6" stroke="var(--rose)" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M5 22h20" stroke="rgba(244,114,182,.55)" stroke-width="1.6" stroke-linecap="round"/>
              </svg></div>
              <div style="text-align:center;">
                <div class="nt">You download &amp; open</div>
                <div class="ns">decrypted on your device</div>
              </div>
            </div>
          </foreignObject>
        </g>

      </svg>

      <div class="legend">
        <span><i style="background:var(--teal)"></i>You</span>
        <span><i style="background:var(--coral)"></i>buffer secure environment</span>
        <span><i style="background:var(--violet)"></i>Processing secure environment</span>
        <span><i style="background:var(--brand-orange)"></i>Attestation</span>
        <span><i style="background:var(--rose)"></i>Result</span>
        <span style="color:rgba(157,140,255,.6);">▢ Sealed zone</span>
      </div>
    </div>
  </div>

  <!-- ── RIGHT: SCROLLING STEPS ── -->
  <div class="steps-col">

    <section class="step" data-step="1"
      data-nodes="n-user n-browser" data-paths="p-user-browser" data-balls="b-user-browser">
      <p class="num">Step 01</p>
      <h2>You sign in</h2>
      <p>You log in and reach <strong>your Browser</strong> — the only place your data is ever readable, and the tool that locks it before it goes anywhere.</p>
    </section>

    <section class="step" data-step="2"
      data-nodes="n-mw" data-paths="p-mw-attest" data-balls="b-mw-attest"
      data-shell="mw" data-att-x="474" data-att-y="140" data-trust="1">
      <p class="num">Step 02</p>
      <h2>The secure environment proves it is real</h2>
      <p>Before anything moves, the <strong>buffer secure environment</strong> sends an attestation report. Your Browser checks it and confirms the secure environment is genuine, sealed hardware that hasn't been tampered with.</p>
      <span class="chip lock">checked and approved</span>
    </section>

    <section class="step" data-step="3"
      data-nodes="n-browser n-mw" data-paths="p-browser-mw" data-balls="b-browser-mw"
      data-shell="mw" data-trust="1">
      <p class="num">Step 03</p>
      <h2>Your data goes in, locked</h2>
      <p>Your Browser encrypts the dataset and seals the key so that <strong>only that verified secure environment</strong> can open it. The unlocked key never leaves your device — what travels is useless to anyone who intercepts it.</p>
    </section>

    <section class="step" data-step="4"
      data-nodes="n-mw n-buffer" data-paths="p-mw-buffer" data-balls="b-mw-buffer"
      data-shell="mw" data-trust="1">
      <p class="num">Step 04</p>
      <h2>Held as ciphertext only</h2>
      <p>The buffer keeps just <strong>encrypted chunks</strong> and a key it can open solely inside its own sealed memory. It is a buffer that can carry your data but never read it — so you can close the tab and walk away.</p>
      <span class="chip">buffered, never readable</span>
    </section>

    <section class="step" data-step="5"
      data-nodes="n-mw n-sched" data-paths="p-mw-sched" data-balls="b-mw-sched"
      data-shell="mw" data-trust="1">
      <p class="num">Step 05</p>
      <h2>Queued for a private secure environment</h2>
      <p>A <strong>scheduler</strong> hands your job to a processing secure environment from a fleet of confidential machines. One is always kept warm and ready, so your data moves on without waiting for a machine to boot.</p>
    </section>

    <section class="step" data-step="6"
      data-nodes="n-mw n-enc" data-paths="p-mw-enc" data-balls="b-mw-enc"
      data-shell="mw enc" data-att-x="430" data-att-y="352" data-trust="1">
      <p class="num">Step 06</p>
      <h2>secure environment-to-secure environment handshake</h2>
      <p>The buffer verifies the <strong>Processing secure environment</strong> over a sealed channel — the same attestation check, machine to machine — then passes the key across, <strong>re-locked to that one secure environment alone</strong>. The key is exposed for only a fraction of a second, then erased.</p>
      <span class="chip lock">attested, then handed over</span>
    </section>

    <section class="step" data-step="7"
      data-nodes="n-enc n-dec" data-paths="p-enc-dec" data-balls="b-enc-dec"
      data-shell="enc" data-trust="1">
      <p class="num">Step 07</p>
      <h2>Opened only inside</h2>
      <p>Your data is decrypted <strong>inside sealed memory</strong>. The operators running the servers can't see it. Even the cloud provider hosting the hardware can't see it. It exists in the clear only in a place no one can look into.</p>
      <span class="chip lock">invisible to the host</span>
    </section>

    <section class="step" data-step="8"
      data-nodes="n-enc n-anon" data-paths="p-enc-anon" data-balls="b-enc-anon"
      data-shell="enc" data-trust="1">
      <p class="num">Step 08</p>
      <h2>Anonymised in private</h2>
      <p>The privacy engine transforms your data — <strong>k-anonymity, differential privacy, or de-identification</strong> for records, images and scans — entirely inside the secure environment. The original, identifiable data never leaves it.</p>
      <span class="chip">plaintext never leaves</span>
    </section>

    <section class="step" data-step="9"
      data-nodes="n-enc n-out n-download" data-paths="p-enc-out p-out-dl" data-balls="b-enc-out b-out-dl"
      data-shell="enc">
      <p class="num">Step 09</p>
      <h2>Locked to you, opened by you</h2>
      <p>The anonymised result is encrypted to a key <strong>only your Browser holds</strong>, then handed back out. You download it and decrypt it on your own device — every step in between only ever moved ciphertext.</p>
    </section>

    <section class="step" data-step="10"
      data-nodes="n-enc n-clean" data-paths="p-out-clean" data-balls="b-out-clean"
      data-shell="enc" data-trust="1">
      <p class="num">Step 10</p>
      <h2>The secure environment is wiped</h2>
      <p>When the job finishes, the processing secure environment is <strong>torn down</strong>. The one-time keys, the decrypted data, and every temporary buffer are gone — nothing survives that could be used to recover what you sent.</p>
      <span class="chip lock">runtime cleared</span>
    </section>

  </div>
</main>

<!-- OUTRO -->
<section class="outro">
  <h2>Start to finish, your data stays <em>yours.</em></h2>
  <p class="sub">Encrypted before it leaves you, carried by a buffer that can't read it, opened only inside secure environments that proved they're genuine, and returned locked to a key only you hold — never seen by the people running the machines.</p>
  <div class="grid">
    <div class="card"><p class="k">Encrypted on the way in</p><p>Locked in your Browser before it leaves you, unreadable in transit and at rest.</p></div>
    <div class="card"><p class="k">secure environments prove themselves</p><p>Every secure environment attests it is genuine, sealed hardware before it is trusted with a key — twice, in a chain.</p></div>
    <div class="card"><p class="k">Opened only inside</p><p>Decrypted and anonymised inside confidential memory, out of reach of operators and the cloud alike.</p></div>
    <div class="card"><p class="k">Keys only you hold</p><p>The result comes back locked to your Browser, and the secure environment that did the work is wiped.</p></div>
  </div>
  <p class="footer-note">spider · confidential anonymisation</p>
</section>

`;
