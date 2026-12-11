import {
  get,
  assert,
  assertEqual,
  assertJsonApiCollection,
  assertJsonApiResource,
} from "../http.js";

function collection(response, type, label) {
  return assertJsonApiCollection(response, type, label);
}

export function registerFrontendContractTests(runner) {
  runner.test("frontend werkingsgebied search", async (t) => {
    const list = collection(
      await get("/werkingsgebieden", { params: { "page[size]": 20 } }),
      "werkingsgebieden",
      "frontend werkingsgebied search source"
    );
    if (list.data.length === 0) {
      t.skip("no werkingsgebieden");
      return;
    }
    const item = list.data.find(
      (entry) =>
        typeof entry.attributes.naam === "string" &&
        entry.attributes.naam.length > 0
    );
    if (!item) {
      t.skip("no werkingsgebied with a naam");
      return;
    }
    const naam = item.attributes.naam;
    const document = collection(
      await get("/werkingsgebieden", {
        params: { "filter[naam]": naam, "page[size]": 5 },
      }),
      "werkingsgebieden",
      "frontend werkingsgebied search"
    );
    assert(document.data.length > 0, `frontend search: filter[naam]=${naam} returned no rows`);
  });

  runner.test("frontend bestuurseenheden by werkingsgebied", async (t) => {
    const gebieden = collection(
      await get("/werkingsgebieden", { params: { "page[size]": 1 } }),
      "werkingsgebieden",
      "frontend bestuurseenheden source"
    );
    if (gebieden.data.length === 0) {
      t.skip("no werkingsgebieden");
      return;
    }
    collection(
      await get("/bestuurseenheden", {
        params: {
          include: "classificatie",
          "filter[werkingsgebied][id]": gebieden.data[0].id,
          sort: "naam",
          "page[size]": 5,
        },
      }),
      "bestuurseenheden",
      "frontend bestuurseenheden by werkingsgebied"
    );
  });

  runner.test("frontend bestuursorganen by bestuurseenheid", async (t) => {
    const eenheden = collection(
      await get("/bestuurseenheden", { params: { "page[size]": 1 } }),
      "bestuurseenheden",
      "frontend bestuursorganen source"
    );
    if (eenheden.data.length === 0) {
      t.skip("no bestuurseenheden");
      return;
    }
    collection(
      await get("/bestuursorganen", {
        params: {
          include: "classificatie",
          "filter[bestuurseenheid][id]": eenheden.data[0].id,
          "filter[:has:heeft-tijdsspecialisaties]": "true",
          sort: "naam",
          "page[size]": 5,
        },
      }),
      "bestuursorganen",
      "frontend bestuursorganen by bestuurseenheid"
    );
  });

  runner.test("frontend bestuursorgaan detail include", async (t) => {
    const organen = collection(
      await get("/bestuursorganen", { params: { "page[size]": 1 } }),
      "bestuursorganen",
      "frontend bestuursorgaan detail source"
    );
    if (organen.data.length === 0) {
      t.skip("no bestuursorganen");
      return;
    }
    assertJsonApiResource(
      await get(`/bestuursorganen/${encodeURIComponent(organen.data[0].id)}`, {
        params: {
          include: "is-tijdsspecialisatie-van.heeft-tijdsspecialisaties,bevat",
        },
      }),
      "bestuursorganen",
      "frontend bestuursorgaan detail include"
    );
  });

  runner.test("frontend mandatarissen by bestuursorgaan", async (t) => {
    const organen = collection(
      await get("/bestuursorganen", { params: { "page[size]": 1 } }),
      "bestuursorganen",
      "frontend mandatarissen by bestuursorgaan source"
    );
    if (organen.data.length === 0) {
      t.skip("no bestuursorganen");
      return;
    }
    collection(
      await get("/mandatarissen", {
        params: {
          sort: "is-bestuurlijke-alias-van.achternaam",
          "page[number]": 0,
          "page[size]": 10,
          "filter[bekleedt][bevat-in][id]": organen.data[0].id,
          include:
            "is-bestuurlijke-alias-van,bekleedt.bestuursfunctie,heeft-lidmaatschap.binnen-fractie,beleidsdomein,status",
        },
      }),
      "mandatarissen",
      "frontend mandatarissen by bestuursorgaan"
    );
  });

  runner.test("frontend mandatarissen by persoon", async (t) => {
    const personen = collection(
      await get("/personen", { params: { "page[size]": 1 } }),
      "personen",
      "frontend mandatarissen by persoon source"
    );
    if (personen.data.length === 0) {
      t.skip("no personen");
      return;
    }
    collection(
      await get("/mandatarissen", {
        params: {
          sort: "bekleedt.bestuursfunctie.label",
          "page[number]": 0,
          "page[size]": 10,
          "filter[is-bestuurlijke-alias-van][id]": personen.data[0].id,
          include: [
            "is-bestuurlijke-alias-van.is-kandidaat-voor",
            "bekleedt.bestuursfunctie",
            "bekleedt.bevat-in.is-tijdsspecialisatie-van",
            "bekleedt.bevat-in.is-tijdsspecialisatie-van.classificatie",
            "bekleedt.bevat-in.is-tijdsspecialisatie-van.bestuurseenheid.classificatie",
            "bekleedt.bevat-in.is-tijdsspecialisatie-van.bestuurseenheid.werkingsgebied",
            "heeft-lidmaatschap.binnen-fractie",
            "beleidsdomein",
            "status",
          ].join(","),
        },
      }),
      "mandatarissen",
      "frontend mandatarissen by persoon"
    );
  });

  runner.test("frontend export filters", async (t) => {
    for (const format of ["text/turtle", "text/csv"]) {
      const document = collection(
        await get("/exports", {
          params: {
            sort: "-created",
            "filter[format]": format,
            "page[size]": 1,
          },
        }),
        "exports",
        `frontend export ${format}`
      );
      if (document.data.length > 0) {
        assertEqual(
          document.data[0].attributes.format,
          format,
          `frontend export ${format}: format`
        );
      }
    }
  });
}
