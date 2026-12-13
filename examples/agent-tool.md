# Agent tool example

`query(spec)` is the deterministic tool an external agent can call. Pulse Chart itself never calls an LLM.

Tool definition:

```json
{
  "name": "query",
  "description": "Find closed candles matching a validated chart query.",
  "parameters": { "$ref": "../docs/query-spec.schema.json" }
}
```

Example call for “which candles closed above SMA 10?”:

```json
{
  "kind": "filter",
  "conditions": [
    { "field": "close", "op": ">", "ref": { "indicator": "sma", "period": 10 } }
  ]
}
```

The result contains match timestamps and values; the caller can use those timestamps as evidence markers.
