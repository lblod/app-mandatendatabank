# Changelog

## 1.17.0 (2026-12-01)

- Add `project-scripts` and a read-only `test-api` contract test for the public API, including the queries used by the frontend. The report stores the `meta.count` of every collection and can compare it with a baseline report.
- Rename the `virtuoso` service to `triplestore` so the maintenance scripts use their default hostname. Update any local or production override that still targets `virtuoso` before starting the new stack.
- Upgrade low-risk platform images: nginx 1.30.8, mu-cache 2.3.0, mu-file-service 3.5.3, mu-identifier 1.11.0 and mu-dispatcher 2.1.1.
- Upgrade migrations, delta notifier and sparql parser: mu-migrations-service 0.9.0, delta-notifier 0.4.1 and sparql-parser 0.0.15. The 0.4.1 tag is missing on Docker Hub, so the compose file pins the v0.4.1 build by digest.
- Remove the obsolete `optOutMuScopeIds` options from the delta rules. delta-notifier 0.4.1 does not support them, so initial-sync deltas are no longer filtered for the resource cache and report generator.
- Upgrade mu-cl-resources to 1.27.2. Unknown sort and filter fields now return 406 instead of 500; the API test keeps this as a known warning.
- Upgrade both consumers to delta-consumer 0.4.1.
- Upgrade Virtuoso to 1.4.0. This requires a database dump and reload.
- Fix the ADMS namespace, two dead dispatcher routes, the duplicate nginx cache header, the duplicate Virtuoso setting and the consumer variable names in the README.
- Keep the report generator and email service on their current images until real mail configuration is available.

### Deploy instructions

One maintenance window. Bring the stack down, check out the commit that added
the project scripts, and run the baseline test with the old `virtuoso` service
name. Create the backup and dump while the old stack is running. Stop the old
stack, rename `virtuoso` to `triplestore` in any local or production override,
check out the release, and reload Virtuoso. The API test is the gate.

```
drc down --remove-orphans
git checkout 5997516
# Keep the override on the old `virtuoso` service key for the baseline.
drc up -d
mu script project-scripts test-api --json /data/app/data/api-before.json

# The old compose file still calls the service `virtuoso`.
mu script virtuoso create-backup "backup_$(date +%F)_" virtuoso
mu script virtuoso maintenance dump_quads virtuoso
ls -lh data/db/backups data/db/dumps

drc down --remove-orphans
# Rename the `virtuoso` service key to `triplestore` in your local or
# production override.
git checkout v1.17.0
drc pull
```

Expected baseline: 124 passed, 0 failed, 4 known warnings, 107 skipped. The
report stores the resource counts for the after-upgrade comparison.

The test runs in a temporary container. A path under `/tmp` is lost when the
container exits. `/data/app/` is the project root inside the script container,
so the reports are written to `data/` on the host.

The baseline uses the old compose file, so the override must still use the
`virtuoso` service key at that point. Rename it only after the second
`drc down`.

The backup scripts default to the hostname `triplestore`. Pass `virtuoso`
because the old compose file is still checked out.

#### Virtuoso

Do not continue if the backup or dump is missing or empty. Copy the database
folder, move the dumps and remove the old database files:

```
cp -a data/db "data/db-pre-1.4.0-$(date +%F)"
mkdir -p data/db/toLoad
mv data/db/dumps/* data/db/toLoad
rm -f data/db/virtuoso.db data/db/virtuoso.trx data/db/virtuoso.pxa
rm -f data/db/virtuoso-temp.db data/db/.data_loaded data/db/.dba_pwd_set data/db/.backup_restored
drc up -d triplestore
drc logs -f triplestore
```

When the load is done, check it:

```
drc exec triplestore isql-v
SQL> select * from DB.DBA.load_list;
SQL> exit;
```

Every file must have `ll_state = 2`.

#### Rest of the stack

```
drc up -d database migrations
drc logs -f migrations
drc up -d
mu script project-scripts test-api --json /data/app/data/api-after.json --compare /data/app/data/api-before.json
```

Wait for the migrations and for one successful sync on both consumers.
Expected: 124 passed, 0 failed, 4 known warnings, 107 skipped. The count
comparison must report no changes. If the consumers synced live data during the
window, rerun with `--allow-count-changes` and review the reported differences.

After the comparison passes, remove the reports:

```
rm -f data/api-before.json data/api-after.json
```

The report generator and email service stay on their current images until real
mail configuration is available.

#### If something fails

- Non-Virtuoso service: revert its image tag, run `drc up -d <service>` and run
  the API test again.
- Virtuoso: run `drc down`, restore `redpencil/virtuoso:1.3.0-rc.1` and the
  backup or the `data/db-pre-1.4.0-*` folder, then start the stack with
  `drc up -d triplestore` and test.
- Keep the Virtuoso backup for at least one day after a clean run.

#### Release tagging

```
git tag v1.15.4 a347bb1
git tag v1.16.0 0363f11
git tag v1.17.0
git push origin v1.15.4 v1.16.0 v1.17.0
```

## 1.16.0 (2026-04-15)

- Frontend [v0.14.5](https://github.com/lblod/frontend-mandatendatabank/blob/1d010968452c760320d62e40b261e391120aaac2/CHANGELOG.md#v0145-2026-03-26),[v0.14.4](https://github.com/lblod/frontend-mandatendatabank/blob/faa33a715352a4503f973ca9b29f90114f6d7e04/CHANGELOG.md#v0144-2026-03-25)

### Deploy instructions

```
drc up -d mandaten
```

## 1.15.4 (2026-03-20)

- Hotfix: Rename delta-notifier to deltanotifier. (There was a mismatch with the service name and the URL used by sparql-parser. Opted to rename the service instead of fixing the URL because Loket also uses the name without hyphen.)

### Deploy instructions

Restart `deltanotifier` and remove `delta-notifier` containers:

```
drc up -d --remove-orphans deltanotifier
```

## 1.15.3 (2025-12-23)
- Bump download-generator-service: https://binnenland.atlassian.net/browse/DL-6785

## 1.15.2 (2025-09-16)
- Remove Werkingsgebieden (and niveaus) that confuses users https://binnenland.atlassian.net/browse/DL-6786
### Deploy notes
```
drc restart migrations op-public-consumer
```
## 1.15.1 (2025-09-03)
- Bump mandaten-download-generator-service [DL-6768]
## 1.15.0 (2025-05-06)
- Change database from mu-auth to sparql-parser [DL-6562]
- Bump virtuoso (required for the sparql-parser)
- Bump frontend

### Deploy notes
#### For upgrading virtuoso
[This README](https://github.com/Riadabd/upgrade-virtuoso) provides the necessary steps for upgrading the database. **NOTE**: This will involve shutting down the app for small period of time (around 30 minutes).
#### For the database and frontend
```
drc up -d database mandaten
```
## 1.14.0 (2025-03-24)
- Sync from OP public [DL-6394]
- Update op consumer config to avoid accidental deletes
- Frontend [v0.14.1](https://github.com/lblod/frontend-mandatendatabank/blob/1ed37a9357269cb360561468e583548da1d7419a/CHANGELOG.md#v0141-2025-03-20)

### Deploy notes

WARNING The sync should be deployed after https://github.com/lblod/app-digitaal-loket/pull/638

```
drc down;
```
Update `docker-compose.override.yml` to remove the config of `op-public-consumer` and replace it by:
```
  op-public-consumer:
    environment:
      DCR_SYNC_BASE_URL: "https://organisaties.abb.vlaanderen.be" # or another endpoint
      DCR_LANDING_ZONE_DATABASE: "virtuoso" # for the initial sync, we go directly to virtuoso
      DCR_REMAPPING_DATABASE: "virtuoso" # for the initial sync, we go directly to virtuoso
      DCR_DISABLE_INITIAL_SYNC: "false"
      DCR_DISABLE_DELTA_INGEST: "true"
```
Then:
```
drc up -d virtuoso migrations
drc up -d database op-public-consumer
# Wait until success of the previous step
```
Then, update `docker-compose.override.yml` to:
```
  op-public-consumer:
    environment:
      DCR_SYNC_BASE_URL: "https://organisaties.abb.vlaanderen.be" # or another endpoint
      DCR_LANDING_ZONE_DATABASE: "database"
      DCR_REMAPPING_DATABASE: "database"
      DCR_DISABLE_DELTA_INGEST: "false"
      DCR_DISABLE_INITIAL_SYNC: "false"
```
```
drc up -d
```
## 1.13.2 (2024-12-17)
### General
 - flush data and re-init consumer. It has never been properly deployed
### Deploy notes
```
drc down;
```
Update `docker-compose.override.yml` to:

```
  mandatendatabank-consumer:
    environment:
      DCR_SYNC_BASE_URL: "https://loket.lokaalbestuur.vlaanderen.be"
      DCR_DISABLE_DELTA_INGEST: "false"
      DCR_DISABLE_INITIAL_SYNC: "false"
```
Then:
```
drc up -d migrations
drc up -d database mandatendatabank-consumer
# Wait until success
drc up -d
```

## 1.13.1 (2024-09-06)
### General
 - flush data and re-init consumer. It has never been properly deployed
### Deploy notes
```
drc down;
```
Update `docker-compose.override.yml` to:

```
  mandatendatabank-consumer:
    environment:
      DCR_SYNC_BASE_URL: "https://loket.lokaalbestuur.vlaanderen.be"
      DCR_DISABLE_DELTA_INGEST: "false"
      DCR_DISABLE_INITIAL_SYNC: "false"
```
Then:
```
drc up -d migrations
drc up -d database mandatendatabank-consumer
# Wait until success
drc up -d
```

## 1.13.0 (2024-09-06)
### Changes
- Frontend (`v0.14.0`)[https://github.com/lblod/frontend-mandatendatabank/blob/master/CHANGELOG.md#v0140-2024-06-27]
- Update the dispatcher config for the new frontend (DL-6037)
### Deploy notes
#### Environment variable changes
The new dispatcher setup expects a different flow of microservices. Instead of entering the frontend microservice, which then calls the backend, we need to enter the identifier first.

In the `docker-compose.override.yml` file, move the `VIRTUAL_HOST`, `LETSENCRYPT_HOST` and `LETSENCRYPT_EMAIL` environment variables from the `mandaten` (frontend) service to the `identifier` service.

### Docker commands
- `drc up -d`

## 1.12.0 (2024-09-03)
- prepare LMB cutover, taking the opportunity to bump the consumer [DL-6144]
### deploy notes
Take a backup before deploying.
```
drc down
rm -rf data
```
Ensure first `docker-compose.override.yml`
```
  mandatendatabank-consumer:
    environment:
      DCR_SYNC_BASE_URL: 'https://loket.lokaalbestuur.vlaanderen.be'
      DCR_DISABLE_INITIAL_SYNC: 'false'
      DCR_DISABLE_DELTA_INGEST: 'false'
```
```
drc up -d migrations
```
```
drc up -d
```
After that ensure in `docker-compose.override.yml`:
```
  mandatendatabank-consumer:
    environment:
      DCR_SYNC_BASE_URL: 'https://loket.lokaalbestuur.vlaanderen.be'
      DCR_DISABLE_INITIAL_SYNC: 'false'
      DCR_DISABLE_DELTA_INGEST: 'false'
      BYPASS_MU_AUTH_FOR_EXPENSIVE_QUERIES: 'false'
```

## 1.11.1 (2024-08-12)
 - Add missing `restart`, `labels` and `logging` keys. [DL-6095]
### Deploy Notes
#### Docker Commands
 - `drc up -d delta-producer-report-generator`
## 1.11.0 (2022-03-09)
### :house: Internal
- maintenance frontend packages
### :rocket: Enhancement
- change contact email
