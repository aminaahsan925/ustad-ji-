"""Which way of asking for two sentences is fastest? python -m scripts.speed"""

import time

from google import genai

from app.config import settings

client = genai.Client(enterprise=True, project=settings.project, location=settings.location)
ASK = ("Tell a shop owner that {{people}} customers left and cost {{leak}}. Two short sentences. Never type a digit. "
       "Use each placeholder exactly as written.")
low = {"thinking_config": {"thinking_level": "low"}, "temperature": 0.2}
schema = {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]}
ways = {
    "plain": low,
    "json": low | {"response_mime_type": "application/json", "response_json_schema": schema},
    "tool": low | {"tools": [{"function_declarations": [{"name": "say", "description": "Say this to the owner", "parameters_json_schema": schema}]}],
                   "tool_config": {"function_calling_config": {"mode": "ANY"}}},
}
for name, config in ways.items():
    for _ in range(3):
        start = time.time()
        try:
            r = client.models.generate_content(model=settings.gemini_model, contents=ASK, config=config)
            said = dict(r.function_calls[0].args) if r.function_calls else r.text
        except Exception as error:
            said = repr(error)[:200]
        print(name, round(time.time() - start, 1), str(said)[:110], flush=True)
