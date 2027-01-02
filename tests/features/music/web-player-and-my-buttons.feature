Feature: The web player and my own play buttons

  @core @39/takes-turns @39/switched-off-and-on
  Scenario: My queue waits while a site plays, and carries on when the site is gone
    Given "Tidewater" is at 1:20
    And up next are:
      | song    |
      | Amber   |
      | Low Sun |
    When I play "Moonlit Music" in the web player
    And 10 minutes pass
    Then viewers can hear "Moonlit Music"
    And viewers haven't heard "Amber"
    And up next are:
      | song    |
      | Amber   |
      | Low Sun |
    When I remove the site "Moonlit Music" from ShowSteward
    Then viewers can hear "Tidewater" from 1:20
    When I play "Moss Radio" in the web player
    And I turn off "Web player"
    Then viewers can't hear "Moss Radio"
    And I can't hear "Moss Radio"
    And viewers can hear "Tidewater" from 1:20

  @core @39/controls-and-title
  Scenario: My buttons work the site, and its song shows on stream
    Given ShowSteward's tray icon is running
    And "Tidewater" was playing until I played "Moonlit Music" in the web player
    When the site "Moonlit Music" plays "Golden Hour" by "Ana Lune"
    Then viewers see "Golden Hour"
    And viewers see "Ana Lune"
    When I press "Next" on "my deck"
    Then the site "Moonlit Music" is told "next song"
    When I press "Previous" on "my keyboard"
    Then the site "Moonlit Music" is told "previous song"
    When I press "Pause" on "the dashboard"
    And 1 minute passes
    Then the site "Moonlit Music" is told "pause"
    And viewers hear nothing
    When I press "Play" on "the dashboard"
    And I play "Tidewater"
    Then the site "Moonlit Music" is told "pause"
    And viewers can hear "Tidewater"

  @core @music/forgotten-site-starts-nothing
  Scenario Outline: A site I paused on <where> and forgot about
    Given ShowSteward's tray icon is running
    And "Tidewater" was playing until I played "Moonlit Music" in the web player
    When I press "Pause" on "<where>"
    And I close the Studio
    And 20 minutes pass
    Then the site "Moonlit Music" is closed
    And viewers hear nothing
    When I press "Play" on "my deck"
    Then viewers can hear "Tidewater"

    Examples:
      | where         |
      | the dashboard |
      | its own page  |

  @core @music/gap-between-site-songs
  Scenario: A quiet moment on a site whose buttons ShowSteward can't reach
    Given ShowSteward's tray icon isn't running
    And "Tidewater" was playing until I played "Moonlit Music" in the web player
    When "Moonlit Music" is silent for 9 seconds
    Then viewers hear nothing
    When 1 second passes
    Then viewers can hear "Tidewater"

  @core @39/songs-in-played
  Scenario: The songs of a site in what has played
    Given ShowSteward's tray icon is running
    And I am live
    And "Moonlit Music" is labelled "Do not stream"
    When it is "20:01"
    And the site "Moonlit Music" plays "Golden Hour" by "Ana Lune"
    Then what has played this stream is:
      | time  | song        | label         |
      | 20:01 | Golden Hour | Do not stream |
    When it is "20:05"
    And the site "Moonlit Music" plays "Paper Boats" by "Ana Lune"
    Then what has played this stream is:
      | time  | song        | label         |
      | 20:05 | Paper Boats | Do not stream |
      | 20:01 | Golden Hour | Do not stream |

  @core @music/only-the-web-players-song
  Scenario: ShowSteward never mistakes another player for a site that doesn't share its song
    Given ShowSteward's tray icon is running
    And I am live
    And "Moonlit Music" doesn't share its songs
    When I play "Moonlit Music" in the web player
    Then nothing has played this stream
    When another app plays "A song elsewhere"
    And I press "Next" on "my deck"
    Then viewers don't see "A song elsewhere"
    And the other app isn't told anything
    When I listen to the sound "#bonk" in the Studio
    And I press "Next" on "my deck"
    Then viewers don't see "#bonk"
    And "#bonk" is playing

  @core @78c/pause-from-dashboard
  Scenario: My buttons when ShowSteward can't reach the site's own
    Given ShowSteward's tray icon isn't running
    And viewers can hear "Moonlit Music"
    When I press "Next"
    Then I am told "ShowSteward can't reach Moonlit Music's own buttons while the tray icon isn't running. Skip the track on its page."
    And viewers can hear "Moonlit Music"
    When I press "Previous"
    Then I am told "ShowSteward can't reach Moonlit Music's own buttons while the tray icon isn't running. Go back a track on its page."
    And viewers can hear "Moonlit Music"
    When I press "Pause"
    Then viewers hear nothing
    And I am warned "Moonlit Music is still playing on its own page, and its sound is held back. Pause it there."
    When I press "Play"
    Then viewers can hear "Moonlit Music"
    And I am not warned "Moonlit Music is still playing on its own page"

  @core @music/site-skip-refused
  Scenario Outline: Why the site's buttons can't be reached on <computer>
    Given ShowSteward is running on "<computer>"
    When I play "Moonlit Music" in the web player
    Then the web player says "<why>"
    When I press "Next"
    Then I am told "<words>"
    And viewers can hear "Moonlit Music"

    Examples:
      | computer | why                                                                           | words                                                                                     |
      | Linux    | On Linux, ShowSteward doesn't reach them yet, so use the site's own buttons   | ShowSteward can't reach Moonlit Music's own buttons on Linux. Skip the track on its page. |

    @mac
    Examples:
      | computer | why                                                                           | words                                                                                     |
      | a Mac    | On a Mac, ShowSteward has no way to reach them, so use the site's own buttons | ShowSteward can't reach Moonlit Music's own buttons on a Mac. Skip the track on its page. |

  @screen @78c/page-says-whats-missing @78c/media-keys-press-nothing
  Scenario: The page promises only what works while the tray icon isn't running
    Given ShowSteward's tray icon isn't running
    And I am on the Web player page
    When I press "How it works"
    Then the list "What stays on their page" has "Play, pause and skip, and the track title. ShowSteward's tray icon reaches them, and it isn't running. Quit ShowSteward and open it again"
    And the list "What ShowSteward can do here" has "Pause from the dashboard, decks and hotkeys, by holding its sound back while the site plays on"
    And the page doesn't say "Play, pause and skip, from the dashboard, decks and hotkeys"
    And the page doesn't say "Show the track title on your now-playing widget"
    When I press the key "Escape"
    And the site "Moonlit Music" plays "Golden Hour" by "Ana Lune"
    And I press "How it works"
    Then the list "What stays on their page" has "Play, pause and skip, and the track title. ShowSteward's tray icon reaches them, and it isn't running. Quit ShowSteward and open it again"
    And the page doesn't say "Play, pause and skip, from the dashboard, decks and hotkeys"
    When I press the key "Escape"
    And the media keys are pressed inside the site's page
    Then "Moonlit Music" is playing
    And its own title is "Moonlit Music", not "Golden Hour"

  @by-hand @music/real-site-with-real-buttons @to-build
  Scenario: A real site with my real buttons
    Given ShowSteward's tray icon is running, and a real site plays in the web player
    When I use Play, Pause, Next and Previous on the dashboard, my deck and with hotkeys
    Then the site does each of them
    And the now-playing card shows its song

  @by-hand @78c/web-player-on-a-mac @to-build
  Scenario: The web player on a Mac
    Given ShowSteward on a Mac, with a site playing in the web player
    When I press Pause, Play and Next on the dashboard
    Then Pause holds the site's sound back and Play lets it through again
    And Next says it can't skip on a Mac
