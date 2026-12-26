# Contributor guidance

This guidance is advisory; existing checks and approvals remain unchanged. Follow
[CONTRIBUTING.md](CONTRIBUTING.md) and the [capability specification](docs/capability-specification.md).

- Before changing observable behavior, identify the owner, contract and affected versions; propose
  the specification delta with concrete positive and negative acceptance examples. Seek an owner
  decision when intent is ambiguous. For a bug fix, capture the intended rule and failing example;
  leave disputed drift unresolved rather than treating implementation as approval.
- Verify the examples and update affected specifications, schemas, tests, documentation and
  runbooks together in the PR. Record checks, gaps, unverified cases and cross-repository owners
  and pins. Keep domain tests local and examples synthetic.
- For an internal change, explain why it has no observable effect and identify regression evidence.
  Never treat fixture tests, metadata or implementation alone as proof of owner intent or a live
  integration.
