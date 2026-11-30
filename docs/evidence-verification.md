# Evidence assessment (V2.5 initial)

ZERO AGENT now runs a separate model-assisted assessment after a research answer is synthesized and source IDs are audited.

## What it does

- Extracts up to 20 atomic factual claims from the final answer.
- Compares each claim with up to 20 retrieved evidence records and their excerpts.
- Assigns one status: `supported`, `partially_supported`, `unsupported`, `contradicted`, or `unclear`.
- Filters every returned source ID against the actual evidence ledger, so invented IDs are discarded.
- Returns short explanations and aggregate counts to the API and UI.

## What it does not prove

- This is an AI-assisted second pass, not a deterministic fact checker or independent external audit.
- By default, it may use the same Workers AI model that planned or synthesized the answer. Set `VERIFIER_MODEL` to select a separate configured model if one is available.
- The reviewer can still miss subtle contradictions, misunderstand a source, or make classification errors.
- `supported` means the supplied excerpt appears to directly support the claim; it does not establish that the source itself is correct.
- No evidence records means the assessment is skipped, not passed.

The UI explicitly labels this as AI-assisted and not proof. Human review remains important for high-impact decisions.


## Draft-claim provenance guard

The reviewer must now return an exact `answer_quote` copied from the draft for every assessed claim. The runtime checks that this quote occurs in the actual draft (after conservative Unicode/whitespace normalization). Claims without a verifiable draft quote are retained only as `unclear`; they cannot be reported as supported, partially supported, or contradicted. This proves the assessed wording is anchored to the draft, not that the source entails the claim. Supporting source excerpts are still separately checked against original-page evidence.
