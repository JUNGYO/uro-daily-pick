import {test,expect} from "../../frontend/node_modules/@playwright/test/index.mjs";
import AxeBuilder from "../../frontend/node_modules/@axe-core/playwright/dist/index.mjs";
for(const width of [1440,390,320]) test("Term atlas linked evidence at "+width,async({page},info)=>{
 await page.route(/https?:\/\//,r=>new URL(r.request().url()).hostname==="127.0.0.1"?r.continue():r.abort());
 await page.setViewportSize({width,height:1050});
 await page.goto("/uro-daily-pick/insights");
 await expect(page.getByRole("heading",{name:"Research atlas"})).toBeVisible();
 await expect(page.locator(".tm-strip")).toContainText("10");
 await expect(page.getByRole("group",{name:"Concept map from full texts"})).toBeVisible();
 await expect(page.locator(".tm-graph")).toContainText("15 concepts");
 expect(await page.locator(".tm").innerText()).not.toMatch(/[가-힣]/);
 await page.screenshot({path:info.outputPath("overview.png")});
 await page.getByLabel("Search all terms").fill("전립선암");
 await page.getByLabel("Search all terms").press("Enter");
 await expect(page).toHaveURL(/term=M0017834/);
 const count=await page.locator(".tm-rank").count();
 await page.getByLabel("Search all terms").fill("PSA");
 await page.getByLabel("Search all terms").press("Enter");
 await expect(page).toHaveURL(/pair=M0026444/);
 await expect(page.locator(".tm-rank")).toHaveCount(count);
 await expect(page.locator(".tm-compare")).toContainText("All papers 4");
 await expect(page.locator(".tm-paper")).toHaveCount(4);
 await expect(page.locator(".tm-paper .tm-source")).toHaveText(["Both indexes","Combined","AI","MeSH"]);
 await expect(page.getByRole("region",{name:"Study mix"})).toContainText("Review");
 await page.locator(".tm-compare").getByRole("button",{name:/Study details/}).click();
 await expect(page.locator(".tm-paper")).toHaveCount(2);
 await page.locator(".tm-compare").getByRole("button",{name:/Reported results 1/}).click();
 await expect(page.locator(".tm-paper")).toHaveCount(1);
 await expect(page).toHaveURL(/evidence=results/);
 await page.locator(".tm-paper").getByRole("button",{name:/Study details.*1 result/}).click();
 await expect(page.getByRole("region",{name:"Reported results"})).toBeVisible();
 await page.screenshot({path:info.outputPath("pair.png")});
 await page.getByLabel("Study design").selectOption("rct");
 await expect(page.locator(".tm-compare")).toContainText("All papers 1");
 await page.reload();
 await expect(page.getByLabel("Study design")).toHaveValue("rct");
 await expect(page.locator(".tm-selection")).toContainText("Prostate-Specific Antigen");
 expect(await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.querySelector(".tm").scrollWidth)<=innerWidth)).toBe(true);
 if(width===1440) {
  const result=await new AxeBuilder({page}).include(".tm").withTags(["wcag2a","wcag2aa"]).analyze();
  expect(result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
 }
 await page.locator(".tm-paper").getByRole("link",{name:"Citations"}).click();
 await expect(page).toHaveURL(/view=knowledge.*relation=citations.*concept=12345670/);
});

test("AI-only terms discover papers on the same map and preserve filters",async({page})=>{
 await page.goto("/uro-daily-pick/insights");
 await page.getByLabel("Search all terms").fill("Free PSA ratio");
 await page.getByLabel("Search all terms").press("Enter");
 await expect(page).toHaveURL(/term=ai-c{24}/);
 await expect(page.locator(".tm-paper")).toHaveCount(2);
 await page.locator(".tm-mix button").first().click();
 await expect(page.getByLabel("Study design")).toHaveValue("review");
 await expect(page.locator(".tm-paper")).toHaveCount(2);
});
test("unavailable AI does not replace the full text map with an empty count",async({page})=>{
 await page.goto("/uro-daily-pick/insights?scenario=atlas-ai-offline");
 await expect(page.getByRole("alert")).toContainText("AI index unavailable");
 await expect(page.locator(".tm-graph")).toContainText("14 concepts");
 await expect(page.locator(".tm-strip")).toContainText("MeSH only");
});

test("landscape drilldown, network, result comparison and source links", async({page})=>{
 await page.goto("/uro-daily-pick/insights");
 const map=page.getByRole("region",{name:"Topic landscape"});
 await expect(map.locator(".tl-bar-row").first()).toBeVisible();
 await expect(map.locator(".tl-matrix")).toHaveCount(0);
 await map.getByRole("button",{name:"Heatmap"}).click();
 await expect(map.locator(".tl-matrix")).toBeVisible();
 await map.getByRole("button",{name:/Compare periods|Paper share/}).click();
 await map.locator(".tl-name").filter({hasText:"Prostate Cancer"}).click();
 await expect(page).toHaveURL(/term=M0017834/);
 await expect(page.locator(".tm-graph")).toHaveCount(0);
 await map.locator(".tl-name").filter({hasText:"Prostate-Specific Antigen"}).click();
 await expect(page).toHaveURL(/pair=M0026444/);
 await page.locator(".tm-strip").getByRole("button",{name:"Review evidence"}).click();
 await page.getByRole("button",{name:/Inspect result/}).click();
 const box=page.getByRole("region",{name:"Compare results"});
 await expect(box).toContainText("0.70");
 await expect(box.getByRole("link",{name:"View source"})).toHaveAttribute("href",/fulltext\/12345670/);
 await box.getByRole("button",{name:/Remove/}).click();
 await expect(box.locator("article")).toHaveCount(0);
 await map.getByRole("button",{name:"Explore full network"}).click();
 await expect(page.locator(".tm-graph")).toContainText("15 concepts");
});

test("topic timeline distinguishes results from unindexed papers",async({page})=>{
 await page.goto("/uro-daily-pick/insights?term=M0017834");
 const history=page.getByRole("region",{name:"Study timeline"});
 await expect(history).toBeVisible();
 await history.getByRole("button",{name:"With results",exact:true}).click();
 await expect(history.locator(".th-bars button:enabled").first()).toBeVisible();
 await history.locator(".th-bars button:enabled").first().click();
 await expect(page).toHaveURL(/evidence=results/);
 await expect(page.locator('.tm-compare button[aria-pressed=true]')).toContainText("Reported results");
});

test("the origin breakdown opens exact sets, including cross-index pairs",async({page})=>{
 await page.goto("/uro-daily-pick/insights?term=M0017834&pair=M0026444");
 const mix=page.getByRole("group",{name:"Index overlap"});
 for (const [kind,badge] of [["MeSH only","MeSH"],["Both","Both indexes"],["AI only","AI"],["Split pair","Combined"]]) {
   const button=mix.getByRole("button",{name:new RegExp(kind+".*1")});
   await button.click();
   await expect(page.locator(".tm-paper .tm-source")).toHaveText([badge]);
 }
 await page.reload();
 await expect(page.locator(".tm-paper .tm-source")).toHaveText(["Combined"]);
 await page.locator(".tm-shortcuts").getByRole("button",{name:"Papers"}).click();
 await expect(page.locator(".tm-paper")).toHaveCount(4);
 await page.locator(".tl-bar-row").filter({hasText:"Prostatectomy"}).click();
 await expect(page).toHaveURL(/term=M0017834&pair=M0026444&evidence=also-M0017824/);
 await expect(page.locator(".tm-paper")).toHaveCount(2);
 await page.getByLabel("Study design").selectOption("rct");
 await expect(page).not.toHaveURL(/evidence=also/);
});

test("a topic can be compared with the rest of the filtered collection",async({page})=>{
 await page.goto("/uro-daily-pick/insights?term=M0017834");
 await page.getByRole("button",{name:"More common here"}).click();
 await expect(page.locator(".tl-periods")).toContainText("Other papers · 6 papers");
 await expect(page.locator(".tl-periods")).toContainText("Selection · 4 papers");
 await page.locator(".tl-bar-row").filter({hasText:"Prostate-Specific Antigen"}).click();
 await expect(page).toHaveURL(/pair=M0026444/);
 await page.getByRole("button",{name:"More common here"}).click();
 await expect(page.locator(".tl-empty").first()).toContainText("Two nonempty groups");
 await page.locator(".tm-shortcuts").getByRole("button",{name:"Network"}).click();
 await expect(page.getByRole("heading",{name:"MeSH + AI network"})).toBeVisible();
});

test("evidence review separates incomplete context, publication types and indexing gaps",async({page})=>{
 await page.goto("/uro-daily-pick/insights?term=M0017834");
 const panel=page.getByRole("region",{name:"Evidence review"});
 await expect(panel).toContainText("No comparable study groups");
 await expect(panel.locator(".er-metric").first()).toContainText("Incomplete context1");
 await panel.locator("summary").click();
 await panel.getByLabel("Find an estimate").fill("recurrence");
 await panel.locator(".er-item").first().click();
 await expect(page.getByRole("region",{name:"Compare results"})).toContainText("0.70");
 await panel.getByRole("button",{name:"Evidence level"}).click();
 await expect(panel.getByLabel("Outcome and measure")).toContainText("recurrence · HR (1)");
 await expect(panel.locator(".er-profile")).toContainText("Consistency is unknown");
 await panel.getByRole("button",{name:/Randomized trial/}).click();
 await expect(page.locator(".tm-paper")).toHaveCount(1);
 await expect(page.locator(".tm-paper")).toContainText("12345670");
 await panel.getByRole("button",{name:"Research gaps"}).click();
 await panel.getByRole("button",{name:"AI coverage"}).click();
 await panel.locator(".er-gap > button").first().click();
 await expect(page.locator(".tm-paper")).toHaveCount(1);
 await expect(page.locator(".tm-paper")).toContainText("12345677");
});
