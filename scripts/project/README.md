# Project scripts

mu-cli scripts for `app-mandatendatabank`. The stack exposes a read-only
JSON:API, so the tests are read-only too.

## test-api

Contract test for the public API. It only uses endpoints that are available
through the API gateway. It checks:

- every routed collection and single resource
- pagination, links, exact filters, search, sorting and sparse fieldsets
- every declared relationship through both the related and `links` endpoint
- every relationship through `include`
- the public API queries used by the frontend: relationship filters, has
  filters, nested sorts and deep includes
- the exports endpoint, sitemap and filehost
- OPTIONS/CORS, JSON content types, unknown routes and write denials
- the `meta.count` of every collection, and comparison with a previous report

```sh
docker compose up -d project-scripts
mu script project-scripts test-api
```

The tests use the current response data. Empty collections are skipped, ids and
filter values come from the response, and pagination lengths come from the
current `meta.count`. No production ids, counts or values are hardcoded.

Options:

- `--strict` treat warnings as failures
- `--verbose` print passing tests and skips too
- `--filter TEXT` run only tests whose name contains `TEXT`
- `--json FILE` write the machine-readable report to `FILE`
- `--compare FILE` compare resource counts with a previous report
- `--allow-count-changes` report count changes as warnings instead of failures

## Resource counts

Every run stores the `meta.count` of every collection in the report. Use a
baseline and an after-upgrade run to check that a database reload did not lose
data:

```sh
mu script project-scripts test-api --json /data/app/data/api-before.json
# upgrade
mu script project-scripts test-api --json /data/app/data/api-after.json --compare /data/app/data/api-before.json
```

The comparison prints `before -> after (delta)` for every changed resource and
fails when a count differs. `--allow-count-changes` turns the differences into
warnings for normal live data syncs. `--compare` needs a report from a full run
of the same test version.

The script runs in a temporary container. A path under `/tmp` is lost when the
container exits. `/data/app/` is the project root inside the script container,
so reports written under `/data/app/data/` are kept on the host. Remove
`data/api-before.json` and `data/api-after.json` after a successful comparison.

Warnings describe API behaviour that is wrong for clients but does not fail the
test by default. The report prints the request, the expected status, the impact
and a suggested fix. Current warnings are:

- `page[size]=0` returns 500 instead of 400
- unknown sort fields return 406 instead of 400
- unknown filter fields return 406 instead of 400
- POST and DELETE return 500 instead of 403 or 405

Environment overrides:

| Variable | Default |
|---|---|
| `API_BASE_URL` | `http://identifier` |
| `HOST_HEADER` | `localhost` |
| `REQUEST_TIMEOUT_MS` | `30000` |

The `project-scripts` service mounts this folder on `/app/scripts`, and
`join_networks` puts the test container on the stack's default network, so the
default `identifier` name resolves.

## Running without mu-cli

Build the test image and run it on the stack network:

```sh
docker build -t mdb-api-tests scripts/project
docker run --rm --network <compose-project>_default \
  -e API_BASE_URL=http://identifier \
  mdb-api-tests
```
