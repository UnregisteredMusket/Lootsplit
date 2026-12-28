import { Website } from "./site";
import { PageHero } from "./parts";
import { resources, type Resource } from "@/lib/website/resources";

const credits = resources.filter((resource) => resource.kind !== "reference");
const references = resources.filter((resource) => resource.kind === "reference");

/** "Find a source": where to look, by subject (copy concept, 2026-12-28). The full records below
 * stay whole; these only point into them. */
const SOURCE_GUIDE: [string, string, [string, string][]][] = [
  [
    "Rules, books and prices",
    "The two System Reference Document entries explain where the service prices come from. For example, the fare for a coach ride between towns comes from SRD 5.1 in both presets. A fence’s starting offer of 30% is a house rule you can change. For material imported from Open5e, check the book credit on the entry. The Open5e third-party books entry lists the notices for individual titles.",
    [
      ["Read the System Reference Documents", "https://www.dndbeyond.com/srd"],
      ["Open5e data sources", "https://open5e.com/api-docs"],
      ["Open Game License v1.0a and Section 15", "/licenses/ogl-1.0a.txt"],
    ],
  ],
  [
    "Session preparation and encounters",
    "The eight steps in Prepare a session follow Michael E. Shea’s Lazy GM’s Resource Document. Lootsplitter supplies the suggestion tables. The 2014 encounter estimate uses the Basic Rules. As DM, you can adjust it for the terrain or your group’s tactics.",
    [
      ["Lazy GM’s Resource Document", "https://slyflourish.com/lazy_gm_resource_document.html"],
      ["Building Combat Encounters (2014)", "https://www.dndbeyond.com/sources/dnd/basic-rules-2014/building-combat-encounters"],
    ],
  ],
  [
    "Map symbols, scenery and sound",
    "The map builder includes 77 stamps from game-icons.net. The optional day and night backgrounds come from willYEE, who reports using Krea 2 to generate the scenes and Real-ESRGAN to enlarge them. Looking for a particular sound? Scene credits cover the music and ambience. The separate effects list covers coins, loot and page turns.",
    [
      ["Map stamp sources", "https://game-icons.net"],
      ["Background credits", "/scenes/fantasy/CREDITS.txt"],
      ["Music and ambience credits", "/audio/scenes/CREDITS.txt"],
      ["Sound effect credits", "/audio/cc0/CREDITS.txt"],
    ],
  ],
  [
    "Software and typefaces",
    "Lootsplitter records a roll before the 3D dice show the result. The dice credits name the projects behind the animation. The text recognition credits explain how Lootsplitter reads scanned pages on your device. Look under Typography for the licenses for Cormorant, Source Sans 3 and Source Serif 4.",
    [
      ["3D dice project", "https://github.com/3d-dice/dice-box-threejs"],
      ["Tesseract.js source", "https://github.com/naptha/tesseract.js"],
      ["Cormorant project", "https://github.com/CatharsisFonts/Cormorant"],
    ],
  ],
];

function ResourceEntry({ resource }: { resource: Resource }) {
  return (
    <article className="ls-credit">
      <h3>{resource.name}</h3>
      <p>{resource.description}</p>
      {resource.license && <p className="ls-credit-license">{resource.license}</p>}
      <ul className="ls-resource-links">
        {resource.links.map((link) => (
          <li key={link.url}>
            <a href={link.url}>{link.label} ↗</a>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function ResourcesPage() {
  return (
    <Website>
      <PageHero kicker="Resources and credits" title="Lootsplitter sources, credits and licenses">
        <p className="ls-lead ls-measure">
          Looking for the source of a shop price, a map symbol or a piece of music? The credits list
          the creators, their work and what changed when Lootsplitter added it.
        </p>
      </PageHero>
      <section className="ls-paper ls-section ls-section-tight" aria-labelledby="find-a-source">
        <div className="ls-wrap ls-stack ls-gap-lg">
          <div className="ls-stack ls-measure">
            <h2 id="find-a-source" className="ls-display">
              Find a source
            </h2>
            <p>
              Start with the credits for rules, artwork, audio and software. The technical
              references list the guides and examples used to build individual tools.{" "}
              <a href="#credits">Browse the full credits</a> ·{" "}
              <a href="#technical">Open technical references</a>
            </p>
          </div>
          <div className="ls-credit-grid">
            {SOURCE_GUIDE.map(([title, text, links]) => (
              <article key={title} className="ls-credit">
                <h3>{title}</h3>
                <p>{text}</p>
                <ul className="ls-resource-links">
                  {links.map(([label, url]) => (
                    <li key={url}>
                      <a href={url}>{label} ↗</a>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="ls-paper ls-section ls-section-tight" aria-labelledby="credits">
        <div className="ls-wrap ls-stack ls-gap-lg">
          <div className="ls-stack">
            <h2 id="credits" className="ls-display">
              Credits
            </h2>
            <p className="ls-lead">
              Content, data, libraries and typefaces that ship with Lootsplitter or that it reads,
              with their creators and licenses.
            </p>
          </div>
          <div className="ls-credit-grid">
            {credits.map((resource) => (
              <ResourceEntry key={resource.name} resource={resource} />
            ))}
          </div>
        </div>
      </section>
      <section className="ls-ink ls-section ls-section-tight" aria-labelledby="technical">
        <div className="ls-wrap">
          <details className="ls-card ls-card-ink ls-disclosure">
            <summary>
              <h2 id="technical">Technical references</h2>
              <span>
                These guides, papers and design examples informed individual tools. For instance,
                Jonathon Doran and Ian Parberry’s research helped shape the quest generator;
                Lootsplitter supplies the quest titles and wording. Lootsplitter doesn’t include
                copies of these reference materials. {references.length} entries.
              </span>
            </summary>
            <div className="ls-credit-grid ls-credit-grid-ink">
              {references.map((resource) => (
                <ResourceEntry key={resource.name} resource={resource} />
              ))}
            </div>
          </details>
        </div>
      </section>
    </Website>
  );
}
