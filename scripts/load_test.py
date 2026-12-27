"""Many owners at once, each request sent to a random server. For local use only.

    python scripts/load_test.py 200 http://localhost:8101 http://localhost:8102
"""

import asyncio
import random
import sys
import time

import httpx

OWNERS, SERVERS = int(sys.argv[1]), sys.argv[2:]
times: list[float] = []


async def call(client, method, path, body=None, ok=(200, 201)):
    began = time.perf_counter()
    response = await client.request(method, random.choice(SERVERS) + "/api" + path, json=body)
    if not path.endswith("/stream"):
        times.append(time.perf_counter() - began)
    if response.status_code not in ok:
        raise RuntimeError(f"{method} {path}: {response.status_code} {response.text[:200]}")
    return response


async def owner(client, number):
    client.headers["x-forwarded-for"] = f"10.{number >> 16 & 255}.{number >> 8 & 255}.{number & 255}"
    run = (await call(client, "POST", "/runs", {"business_id": random.choice(["restaurant", "salon", "clothing"])})).json()["run_id"]
    await call(client, "GET", f"/runs/{run}/stream")
    version = (await call(client, "GET", f"/runs/{run}")).json()["plans"][-1]["version"]
    await call(client, "POST", f"/runs/{run}/approve", {"plan_version": version})
    await asyncio.gather(*[call(client, "POST", f"/runs/{run}/next", {}, ok=(200, 409)) for _ in range(3)])
    await call(client, "GET", f"/runs/{run}/stream")
    events = (await call(client, "GET", f"/runs/{run}")).json()["events"]
    assert sum(e["type"] == "result" for e in events) == 1, "two weeks passed more than once"


async def main():
    async def one(number):
        async with httpx.AsyncClient(timeout=120) as client:
            await owner(client, number)

    began = time.perf_counter()
    results = await asyncio.gather(*[one(n) for n in range(OWNERS)], return_exceptions=True)
    took = time.perf_counter() - began
    failed = [r for r in results if r is not None]
    times.sort()
    print(f"{OWNERS} owners at once on {len(SERVERS)} server(s): {OWNERS - len(failed)} finished the whole story, "
          f"{len(failed)} failed, {took:.1f} s in total")
    print(f"Single requests: half under {times[len(times) // 2]:.2f} s, 95% under {times[int(len(times) * .95)]:.2f} s")
    for error in failed[:3]:
        print(repr(error))


asyncio.run(main())
