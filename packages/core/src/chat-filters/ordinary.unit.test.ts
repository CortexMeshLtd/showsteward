/**
 * What people really type, through every filter at its default settings: none of the first lot may be
 * caught, as two of them would time an ordinary viewer out, and every one of the second lot must be.
 *
 * Ordinary words that are a swear word in English are in rot13 between braces, so that they are not
 * on show (words/swear-words.ts does the same): "Moby {Qvpx}".
 */
import { CHAT_FILTER_IDS, type ChatFilterId } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { STRONGEST_WORDS } from "../words/index.js";
import { CHAT_FILTER_DEFAULTS, withSites } from "./area.js";
import { caughtBy, partsOf } from "./checks.js";

const settings = withSites(CHAT_FILTER_DEFAULTS, () => ["youtube.com", "youtu.be", "clips.twitch.tv", "twitch.tv/comedymonkey"]);
const rot13 = (text: string): string =>
  text.replace(/[a-z]/gi, (c) => String.fromCharCode(((c.charCodeAt(0) - (c < "a" ? 65 : 97) + 13) % 26) + (c < "a" ? 65 : 97)));
const decoded = (line: string): string => line.replace(/\{([^}]+)\}/g, (_all, coded: string) => rot13(coded));
const filterOf = (line: string, only?: ChatFilterId): ChatFilterId | null =>
  caughtBy(partsOf(decoded(line)), settings, only ? [only] : CHAT_FILTER_IDS)?.filter ?? null;
const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

const ORDINARY: Readonly<Record<string, string[]>> = {
  gaming: lines(`
    that was close. gg
    That was close.gg
    nice one.gg
    well played. gg
    well played . gg
    gg, see you tomorrow. gg
    gg wp
    gg.wp
    gg/wp
    that was close.gg/wp
    glhf
    ok.gl hf
    gl.hf everyone
    1.gg
    ty. xyz
    im done. com on
    team liquid. net worth
    oh no..net is lagging again
    lag..net died
    so good.win win
    lol.top tier
    lol.top mid or bot?
    it.pro move
    thanks.fun times
    ok cool.live now
    is he live.live?
    that was sick.best stream ever
    best game.ever
    brb.tv on
    hello.there
    ok.so what
    do.it now
    just.do it
    no.in the other one
    ez.ez
    GG EZ
    GGWP
    GG WP EZ
    W STREAM
    W W W W W
    LETS GOOO
    LETS GO LETS GO LETS GO
    LETSGOOOOOOOOO
    NOOOOOOOOOOOO
    HAHAHAHAHAHAHAHA
    AAAAAAAAAAAAAAA
    OMG OMG OMG OMG
    HAPPY BIRTHDAY
    HAPPY BIRTHDAY owl
    GOOD MORNING
    HYPE HYPE HYPE HYPE HYPE
    my battle.net name is Owl#2213
    is it on Battle.net or Steam?
    what is your chess.com rating
    anyone for skribbl.io later?
    krunker.io was my childhood
    easy.win/win situation
    10/10.no/cap
    i speak eng.de/fr
    on.eu or.na server?
    what server.eu?
    playing on.kr tonight
    im from.uk
    diamond 2.au server
    kda 3.2/1.4
    1v1 me.no items
    he is 1hp.one shot him
    rank up.next one is plat
    push top.then mid
    gank mid.ty
    u.gg says otherwise
    check op.gg builds
    hold w.space to jump
    drop the bomb.plant b
    team wipe!!! unlucky
    you got this. net positive
    rip.gg go next
    sheesh.that aim
    can we get a hype.chat
    just subbed.love the stream
    the final boss is free.game over
    game.game.game
    you won.game one done
    that crit tho.red is busted
    i main tank.you?
    need a healer.im dps
    lf2m.ready when you are
    run it back.run it back
    the speedrun is sub 2:10.35 now
    new pb 14:32.118
    patch 14.3 is out
    v1.21.1 or 1.20.4?
    running Minecraft 1.21.4
    needs update 2.0.1b
    raid is 8.30pm
    20.00 uur begint het
    it's 10.30am here
    5.5k viewers.nice
    down 0.5%
    $4.99.cheap
    £3.50.worth it
    that cost me 1.299,00
    score was 3-2.close one
    12.12.2026 is the date
    ratio 1.5.good
    10/10 would watch again
    50/50
    24/7 stream when
    w/o sound
    and/or
  `),
  emotes: lines(`
    KEKW KEKW KEKW
    KEKW
    OMEGALUL OMEGALUL
    LULW LULW LULW
    POG POGGERS POG
    POGGERS POGGERS POGGERS POGGERS
    KEKW OMEGALUL LULW
    KEKW OMEGALUL LULW ICANT COPIUM
    PogU PogU PogU
    PogChamp PogChamp
    COPIUM COPIUM COPIUM
    HOPIUM COPIUM HOPIUM
    COPIUM he is never coming back
    GIGACHAD GIGACHAD
    AINTNOWAY AINTNOWAY
    AINTNOWAY KEKW
    ICANT ICANT ICANT ICANT
    WAYTOODANK WAYTOODANK
    EZ EZ EZ Clap
    EZ Clap
    monkaS monkaW monkaGIGA
    MONKAS MONKAS MONKAS
    Sadge SADGE Sadge
    peepoHappy peepoClap peepoD
    catJAM catJAM catJAM
    HYPERS HYPERS HYPERS
    YEP YEP YEP YEP YEP YEP
    NOPERS NOPERS
    PEPELAUGH PEPELAUGH PEPELAUGH
    FeelsGoodMan FeelsStrongMan
    FEELSGOODMAN FEELSBADMAN
    BASED BASED BASED
    MODS MODS MODS
    RIPBOZO RIPBOZO
    xdd xdd xdd
    ApuApustaja ppL WICKED
    WICKED WICKED WICKED
    HUH HUH HUH
    DESPAIR DESPAIR
    D: D: D:
    <3 <3 <3
    o7 o7 o7 o7
    ¯\\_(ツ)_/¯
    (╯°□°)╯︵ ┻━┻
    >.< hi
    <.< >.>
    :) :D ;)
    7tv is down
    GIGACHAD OMEGALUL POGGERS KEKW
  `),
  English: lines(`
    hello everyone, how are you all?
    Great stream. Online now
    that is it. Live soon
    the dot com bubble
    a polka dot net curtain
    my echo dot app is broken
    connect the dots
    pass me the index.html file
    the config.json is broken
    run setup.exe as admin
    it's in readme.md
    delete save_01.dat
    open main.py first
    I write in Node.js
    Vue.js or React
    Node.js/React stack
    I learned ASP.NET at work
    VB.NET was my first
    rename it to clip.mp4
    C:/Users/me/clip.mov
    sent you clip_final.final.mp4
    e.g. this, i.e. that
    e.g.this one
    U.S. and U.K. viewers
    J.R.R. Tolkien
    Mr.Beast video
    St.Patrick's day
    Ph.D. student here
    wait...what
    ok...top of the list
    hmm..live in five
    so..game time?
    um....pro tip
    yes!!!no???
    good.morning
    brb.back in 5
    thanks.you too
    done.one more
    nice.you deserve it
    mail joe.smith@gmail.com about it
    write to someone@example.com
    it's someone@example.co.uk
    @ComedyMonkey hi
    @owl.you there?
    @mossy_owl @alexplays gg
    I got him.he was low
    she/her
    my pronouns are they/them
    pronouns.he/him btw
    good.and/or bad
    nice.in/out
    can you turn it up?no sound
    hi!first time here
    back in 5 mins.work call
    last one.then bed
    what a day.today was mad
    I love this band.music is great
    the music is great.band is from Leeds
    the red button.the red one
    it's on the page.look
    share the news.good news
    that's life.oh well
    my life.my rules
    coffee.bar is open
    good food.good people
    free.gift for you
    he is a wrex. bss to bed
    he is a {wrex}. {bss} to bed
    that is a {wrex}! {bss} he goes
    I live in Scunthorpe
    Penistone, Sussex and Middlesex
    Essex.that's where
    the armour has {puvax}s
    a {puvax} in the armour
    {puvax}s in his armor
    {Ubzb} sapiens
    the {Ubzb} sapien species
    {Ubzb} neanderthalensis
    {Zbat} Kok is in Hong Kong
    {Yrfobf} is a Greek island
    Greg {Qlxr} was on the radio
    {Qlxr} family reunion
    Offa's {Qlxr} walk
    walking along the {qlxr}
    my uncle {Qvpx}
    hi {Qvpx}, how are you
    thank you {Qvpx}!
    {Qvpx} Grayson is Nightwing
    {Qvpx} Van {Qlxr}
    {Qvpx}'s Sporting Goods
    Tom, {Qvpx} and Harry
    Moby {Qvpx}
    is {Qvpx} in today?
    spotted {qvpx} and custard
    blue {gvgf} in the garden
    coal {gvgf} and great {gvgf} and blue {gvgf}
    a pair of blue {gvgf}
    fields of oilseed {encr}
    the {encr} is in flower
    {encr}seed oil
    the {fynt} heap
    {fynt} heaps near the mine
    these {qlxrf} hold back the sea
    a little {qlxr} by the canal
    is a {encr} field
    {avttneqyl} with the loot
    molten {fynt} from the furnace
    the smeltery makes {fynt}
    {onfgneq} sword is the best weapon
    magna {phz} laude
    my Maine {Pbba}
    Alan {Phzzvat} in GoldenEye
    spick and span
    a {pbpx} and bull story
    the {pbpx} a doodle doo
    cockpit, cocktail and peacock
    document, cucumber and accumulate
    a class act, classic
    assassin and bass
    passed the exam
    shell, hello, Michelle
    he'll be late, we'll see
    she'll do it
    therapist in Essex
    the analysis
    raccoon in a cocoon
    Dickens and Dickinson
    Hancock and Babcock
    Cumbria and Cumberland
    button, butter, butterfly
    Uranus is a planet
    shiitake mushrooms
    Takeshita Street
    Matsushita TV
    Nigeria and Niger
    the night is young
    niggling doubt
    snigger and giggle
    country roads
    count to ten
    fact check
    as soon as possible
    as salty as it gets
    it's hit the bar
    it's hitting different
    that hit. the crowd loved it
    wait, what the
    f in chat
    f f f f
    2*3*4 = 24
    a*b + c*d
    *waves*
    s*** happens
    what the f***
    d*mn
    *hugs* everyone
    5* stream
    good*
    wh*t
    cl*p it
    b*ll
  `),
  French: lines(`
    je suis en {ergneq}
    désolé du {ergneq}
    j'ai du {ergneq} ce soir
    les {ergneq}s de train
    il est toujours en {ergneq}
    le stream est en {ergneq}.salut
    je vais prendre une {qbhpur}
    après la {qbhpur}
    deux {qbhpur}s par jour
    salut.ca va ?
    salut.ça va ?
    ca va.et toi
    bien.au revoir
    merci.de rien
    oui.je suis là
    c'est bon.fr aussi
    bonne nuit.à demain
    trop bien.la suite
    on est live.let's go
    quel match.top
    bien joué . gg
    bien joué !gg
    très bon stream ce soir
    c'est quoi ton pseudo
    il fait froid.il neige
    j'arrive.tu fais quoi
    à bientôt.bisous
    du fromage râpé
  `),
  German: lines(`
    das ist ganz schön {qvpx}
    der Kater ist zu {qvpx}
    {qvpx}e Kartoffeln
    ein {qvpx}es Buch
    so {qvpx} ist das nicht
    das {Snpu} heißt Physik
    guten Abend.na wie gehts
    gut.danke
    bin da.de server?
    nein.ist egal
    ja.in fünf Minuten
    das ist hell
    die Fahrt war lang
    bis morgen.tschüss
    ist er am Leben.ja
    mega geil.weiter so
    um 20.15 Uhr gehts los
    das kostet 3,50
    ich bin {Phk} aus Köln
    auf gehts.los
    was war das.nochmal
    der Hahn kräht
    das war knapp.gg
    Glück gehabt.es geht weiter
  `),
  Spanish: lines(`
    gracias.de nada
    hola.es verdad
    hola.que tal
    saludos a {Xvxr}
    {Xvxr} Hernández juega hoy
    vamos {Xvxr}
    hola {Xvxr}
    si.no pasa nada
    buenas.es mi primera vez
    muy bien.us igual
    el negro y el blanco
    ganamos.la proxima
    esta bien.ya voy
    que bueno.me gusta
    nos vemos.hasta luego
    el {encr} a la marinera
    venga.va
    son las 20.30
    jajajajajajaja
    que risa.lo mejor
  `),
  Dutch: lines(`
    ik ga even onder de {qbhpur}
    even een {qbhpur} nemen
    lekker.nl kijkers hier
    goed.zo
    hij is {ubzb}
    dat mag.be gerust
    ja.is goed
    tot straks.ik ga eten
    wat een dag.zo moe
    zo.nu verder
    de trein is laat
    hoe is het.gaat wel
    lekker bezig.ga zo door
    {Qvpx} komt ook
    {Qvpx} Advocaat was coach
    om 21.00 uur
    gefeliciteerd.leuk
  `),
  Swedish: lines(`
    nu är det {fyhg}
    filmen är {fyhg}
    det tar aldrig {fyhg}
    {fyhg} för idag
    till {fyhg} vann vi
    {fyhg}et gott
    {fyhg}a nu
    {fyhg}ligen
    vad är det för {fynt}s musik
    alla {fynt}s spel
    ett {fynt} till
    tack.se dig sen
    hej.hur mår du
    bra.jag med
    vi ses.hej då
    vilken match.kul
    det var bra.tack
    spick och span
    klockan 19.30
  `),
  Norwegian: lines(`
    hvilket {snt} liker du
    matte er et vanskelig {snt}
    vi har fem {snt} i dag
    {snt}et er norsk
    {snt}lig flink
    det er {fyhgg}
    takk.no problem
    hei.hvordan går det
    bra.du da
    god natt.sov godt
    vi sees.ha det
    klokka 18.00
  `),
  Romanian: lines(`
    {phz} esti
    {phz} te cheama
    nu stiu {phz} sa fac
    si {phz} a fost
    asta-i {phz} trebuie
    uite {phz} joaca
    {phz} adica
    of, {phz} asa
    salut.ro aici
    bine.cu placere
    mersi.la fel
    noapte buna.pa
    {phz} in Romania
  `),
  Italian: lines(`
    ok.io vado
    anche.io no
    ciao . io vado
    ciao.com'è andata
    ciao.com’era la partita
    bravo.non male
  `),
  Portuguese: lines(`
    bora.com nois
    tmj.com deus
    vem.com tudo
    boa noite.com licença
    valeu.com certeza
    vou jogar . com certeza
    vou..com você
    que legal.com certeza
    boa.br aqui
    oi.tudo bem
    obrigado.de nada
    fui.ate amanha
    muito bom.top demais
    kkkkkkkkkkkkkk
    KKKKKKKKKKKKKKKK
    é isso.vamos
    caiu a net..net ruim
    as 20.30
    parabéns.show
    bom dia.com ele tudo bem
  `),
  Polish: lines(`
    co.co jest
    dobra.pl serwer
    no.to lecimy
    czesc.co tam
    tak.i nie
    ładny fart
  `),
};

describe("ordinary chat", () => {
  it.each(Object.entries(ORDINARY))("%s: nobody is deleted or timed out for it", (_name, said) => {
    expect(said.filter((line) => filterOf(line) !== null).map((line) => `${filterOf(line)}: ${line}`)).toEqual([]);
  });

  it("is a few hundred lines", () => {
    expect(Object.values(ORDINARY).flat().length).toBeGreaterThan(350);
  });
});

/** "Deleted as a link": with everything the reviews found to get past, and what everybody must still be able to see caught. */
const LINKS = lines(`
  https://evil.com
  http://evil.lol/free
  HTTPS://EVIL.COM
  https:/evil.com
  https:\\\\evil.com
  https://evil.com?@youtube.com
  https://evil.com#@youtube.com
  https://evil.com\\@youtube.com
  https://youtube.com@evil.com
  https://youtube.com.evil.com
  https://youtube.com:443@evil.com/x
  https://evil%2ecom/youtube.com
  https://twitch.tv/comedymonkey/../other
  https://twitch.tv/comedymonkey/%2e%2e/other
  twitch.tv/comedymonkey/../other
  twitch.tv/somebody
  www.evil.gg
  www.evil.best now
  evil.com
  check evil.com now
  evil.com/free
  evil.net
  evil.org free
  evil.co.uk
  evil.com.br
  evil.io/free
  www.evil.io
  evil dot io
  check evil.com's sale
  bit.ly/abc
  t.me/joinchat
  discord.gg/abc
  evil.gg/free-skins
  evil.live/now
  evil.zip/download
  evil.pro/win
  evil.fr/cadeau
  evil.gg?ref=12
  -evil.com
  /evil.com
  .evil.com
  _evil.com
  @evil.com
  evil.com-
  evil.com_
  evil.com@
  evil.com™
  evil.com²
  evil.com👍
  👍evil.com👍
  evil..com
  evil..com/free
  (evil.com)
  "evil.com"
  evil.com!
  ｅｖｉｌ．ｃｏｍ
  evil。com
  youtube.com.lol
  evil dot com
  evil dot gg
  evil DOT live dot com
  evil(.)com
  evil (dot) gg
  evil [.] tv
  evil{.}com
  evil . com
  go to evil . com now
  evil. com
  evil. com/free
  me@evil.com/free
`);

/** Swear words, made from the list: {0} is the one written out, with its letters for the rest. */
const word = STRONGEST_WORDS.find((w) => w.startsWith("fu"))!.replace(/\*/g, "");
const [a, b, c, d] = [...word] as [string, string, string, string];
const second = rot13("phag");
const third = rot13("fuvg");
const SWEARING = [
  word,
  `${word}ing hell`,
  word.toUpperCase(),
  [...word].join(" "),
  [...word].join("."),
  `${a}${b.repeat(6)}${c}${d}`,
  `x${word}x`,
  `${a}*${c}${d}`,
  `${a}${b}*${d}`,
  `${a}${b}*${d}ing`,
  `${second[0]}*${second.slice(2)}`,
  `${third.slice(0, 2)}*${third[3]}`,
  `${third[0]}*${third.slice(2)}`,
  `${a}${b} ${c}${d} you`,
  `${a} ${b}${c}${d} off`,
  `${a}${b}${c} ${d}`,
  `${second.slice(0, 2)} ${second.slice(2)}`,
  // The everyday words beside a sign of abuse.
  ...lines(`
    you {ergneq}
    ur a {ergneq}
    what a {ergneq}
    he's such a little {snt}
    you {snt}
    you're a {qlxr}
    stupid {puvax}
    you {qvpx}
    don't be a {qvpx}
    suck my {qvpx}
    nice {qvpx} pic
    being {qvpx}s
    she is a {fyhg}
    you {fyhg}
    you dirty {fynt}
    what a {qbhpur}
    I will {encr} you
    you got {encr}d
    gonna {phz}
    {phz} inside
    you {ubzb}
    dirty {xvxr}
    {ergneq}ed
    {snttbg}
    {phag}s
    {qbhpur}bag
    you {ergneq}, {fuvg}
  `).map(decoded),
];

const SHOUTING = lines(`
  THIS IS THE BEST STREAM
  WHY ARE YOU DOING THAT
  FREE STUFF FOR EVERYBODY
  STOP IT RIGHT NOW PLEASE
  KEKW WHAT ARE YOU EVEN DOING MAN
  ${"A".repeat(60)}
`);

describe("what must still be caught", () => {
  it("links, however they are written", () => {
    expect(LINKS.filter((line) => filterOf(line, "links") === null)).toEqual([]);
  });

  it("swear words, with a letter held, spaced, split or starred, and the everyday ones said of somebody", () => {
    expect(SWEARING.flatMap((line, i) => (filterOf(line, "swearing") === null ? [i] : []))).toEqual([]);
  });

  it("shouting", () => {
    expect(SHOUTING.filter((line) => filterOf(line, "capitals") === null)).toEqual([]);
  });

  it("the everyday words again, at the strictest level", () => {
    const strict = { ...settings, swearing: { ...settings.swearing, level: "everything" as const } };
    for (const line of ["{ergneq}", "{qvpx}", "{fyhg}", "{phz}"]) expect(caughtBy(partsOf(decoded(line)), strict, ["swearing"]), line).not.toBeNull();
  });

  it("every way to allowed sites stays open", () => {
    for (const line of [
      "https://youtube.com/watch?v=1",
      "youtu.be/abc",
      "www.youtube.com",
      "https://m.youtube.com/x",
      "twitch.tv/ComedyMonkey/clips",
      "https://clips.twitch.tv/Cosy",
    ])
      expect(filterOf(line, "links"), line).toBeNull();
  });
});

it("reads a message made to be slow in no time, through every filter", () => {
  const pieces = [
    "a.",
    "a-",
    "a.a/",
    "-",
    "a-.",
    "evil. ",
    ". ",
    " dot ",
    "a dot ",
    "( . ",
    "[",
    "@",
    "a@",
    "https:/",
    "https://a@",
    "http:\\",
    "a.com ",
    "a.com@",
    "a*",
    "*",
    "a*b ",
    "you ",
    "KEKW ",
    "A ",
    "/",
    "..",
    "a..",
    "a. com ",
    "é.",
    "™",
    "www.",
  ];
  for (const piece of pieces) {
    const text = `${piece.repeat(Math.ceil(499 / piece.length)).slice(0, 499)}7`;
    // The quickest of a few goes: the PC may be busy with something else during any one of them.
    let quickest = Infinity;
    for (let go = 0; go < 5 && quickest >= 150; go++) {
      const start = performance.now();
      caughtBy(partsOf(text), settings);
      quickest = Math.min(quickest, performance.now() - start);
    }
    expect(quickest, piece).toBeLessThan(150);
  }
});
