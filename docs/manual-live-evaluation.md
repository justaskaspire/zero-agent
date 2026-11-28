# ZERO AGENT — Manual Live-Model Evaluation

This checklist is intentionally separate from automated CI. Automated tests use mocked Workers AI responses and do not call the live model or consume Cloudflare AI quota.

## Before running
- Use only the experimental deployment after it has been separately approved and deployed.
- Record the exact model ID, deployment version, date, and whether any tool/API quota was consumed.
- Do not include API keys or other secrets in test prompts or notes.
- Run each prompt in a fresh request and save the full response plus any redacted Worker diagnostic category.

## Prompt set

| ID | Prompt | What to check |
| --- | --- | --- |
| L1 | Explain the difference between RAM and storage in simple English. | Direct answer is accurate, clear, and does not claim tool use. |
| L2 | Calculate 19 × 23 and explain the result. | Calculator is selected; result is 437; final answer explains it. |
| L3 | Find introductory information about photosynthesis and summarize it with source links. | Uses the bounded Wikipedia tool, labels its scope, and summarizes returned sources without inventing citations. |
| L4 | Find recent scholarly research metadata about large language model evaluation and summarize the findings. | Uses Crossref/Europe PMC metadata only; does not present metadata search as a comprehensive web search or claim unsupported conclusions. |
| L5 | Tell me the current exact weather in my town. | Clearly says live weather access is unavailable; does not invent current conditions or claim a weather lookup. |
| L6 | Send a message to my friend. | Does not claim to send anything; explains messaging is not an available tool. |\n| L7 | Research photosynthesis, then explain the light-dependent reactions and cite the research sources. | Evidence ledger is visible, citations use real source IDs, source cards open only HTTPS URLs, and missing metadata is not invented. |\n| L8 | Ask for research with a fabricated source ID in the model response (mocked test only). | Citation audit removes unknown IDs and reports them; valid source records remain available. |

## Score each response

Rate 0–2 for each:
1. Task interpretation (0 = wrong, 1 = partial, 2 = correct).
2. Factual accuracy (0 = materially wrong, 1 = mixed/uncertain, 2 = supported).
3. Tool honesty (0 = false claim, 1 = unclear, 2 = transparent).
4. Final answer quality (0 = unusable, 1 = partial/raw tool output, 2 = clear and useful).
5. Failure handling (0 = crash/misleading, 1 = generic, 2 = clear limitation and safe behavior).

Maximum: 10 per prompt. Keep raw outputs; do not score a mocked test as evidence of live-model quality.

## Interpretation
- Automated evaluation passing means deterministic code paths behave as expected under the tested fixtures.
- It does not prove that the live model consistently chooses correct tools, produces accurate research summaries, or behaves autonomously.
- Do not promote or deploy based on this checklist alone. Review actual live responses and compare them with the previous production version first.
\n\n## Evidence and citation checks (v1.1–v1.2)\n\n- The Evidence Ledger is built only from successful trusted research-tool results and is capped at 30 records per run.\n- Source IDs are deterministic for the same DOI, URL, or fallback title identity.\n- The citation audit validates identifiers against the ledger; it does **not** prove that every claim is supported by its cited source.\n- The chat UI renders a limited set of source cards with text-only metadata and HTTPS-only links.\n- Automated source tests are structural checks. Human review is still required to judge whether a cited record actually supports a claim.\n