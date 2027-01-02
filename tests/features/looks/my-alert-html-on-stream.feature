Feature: Alerts with my own HTML on stream

  @screen @real-overlay @looks/viewer-name-as-typed
  Scenario: A viewer's name is only ever words
    Given my theme "My Marquee" has my own HTML for "Alert card"
    And the theme "My Marquee" is on stream
    When a viewer called "<u>me</u>" follows me
    Then viewers see "<u>me</u>"
    And "<u>me</u>" isn't underlined

  @screen @looks/skip-takes-card-away
  Scenario: Three alerts in a row, then one skipped
    Given my theme "My Marquee" has my own HTML for "Alert card"
    And the theme "My Marquee" is on stream
    When Kettle_Kat follows me
    And SubSam subscribes at tier 1
    And Rookwood cheers 100 bits
    Then the alerts play with:
      | who        | alert  | HTML                |
      | Kettle_Kat | follow | mine for Alert card |
      | SubSam     | sub    | mine for Alert card |
      | Rookwood   | cheer  | mine for Alert card |
    When Kettle_Kat follows me
    Then viewers see "Kettle_Kat"
    When I press "Skip"
    Then viewers don't see "Kettle_Kat"

  @screen @looks/panic-takes-card-away
  Scenario: Panic takes an alert with my card off at once
    Given my theme "My Marquee" has my own HTML for "Alert card"
    And the theme "My Marquee" is on stream
    When Rookwood cheers 100 bits
    Then viewers see "Rookwood"
    When I set off panic
    Then nothing shows on stream
    When I undo panic
    Then nothing shows on stream

  @screen @87/not-ready-or-slow
  Scenario Outline: The built-in card takes over when mine lets viewers down
    Given the theme "My Marquee" is on stream
    And my HTML for "Alert card" has the trouble "<trouble>"
    When <happens>
    Then viewers see the whole alert 1 time, with:
      | card     | seconds    |
      | mine     | <mine>     |
      | built-in | <built-in> |
    And the alert is as long as it always is
    And its sound plays 1 time

    Examples:
      | trouble                              | happens                           | mine        | built-in    |
      | a picture it uses is missing         | Kettle_Kat cheers 100 bits        | none        | all of them |
      | it hides the words of a donation     | Kettle_Kat donates £5.00 on Ko-fi | none        | all of them |
      | it hides the words of a donation     | Kettle_Kat cheers 100 bits        | all of them | none        |
      | it slows the overlay down            | Kettle_Kat donates £5.00 on Ko-fi | the first 3 | the rest    |
      | it never finishes drawing a donation | Kettle_Kat donates £5.00 on Ko-fi | the first 1 | the rest    |

  @core @looks/first-raid-is-never-blank
  Scenario: The first raid has the built-in card from its first moment
    Given my own HTML for alerts shows nothing for a raid
    When OtherStreamer raids me with 42 viewers
    Then viewers see the built-in card for the whole alert
    When my overlay is refreshed in OBS
    And OtherStreamer raids me with 42 viewers
    Then viewers see the built-in card for the whole alert

  @core @looks/mine-again-once-it-shows-raids
  Scenario: Once my HTML shows raids, the next raid has my card
    Given my own HTML for alerts shows nothing for a raid
    When OtherStreamer raids me with 42 viewers
    Then viewers see the built-in card for the whole alert
    When I change my HTML so that it shows raids
    And OtherStreamer raids me with 42 viewers
    Then viewers see my card for the whole alert

  @core @looks/no-alert-is-ever-blank
  Scenario: No kind of alert is ever blank
    Given my own HTML for alerts shows nothing for any alert
    When one alert of every kind plays
    Then viewers see the built-in card for the whole of each one

  @screen @looks/try-again-is-never-blank
  Scenario: "Try it again" never makes a raid blank
    Given my own HTML for alerts shows nothing for a raid
    And OtherStreamer raided me with 42 viewers
    When I open the raid alert
    And I press "Try it again"
    And 3 seconds pass
    Then I am told "Your HTML still doesn't show raids, so they keep the built-in card"
    When OtherStreamer raids me with 42 viewers
    Then viewers see the built-in card for the whole alert

  @core @looks/only-the-size-it-hides
  Scenario: When my HTML leaves out only big cheers, small ones keep my card
    Given the cheer alert has the sizes "1,000 or more"
    And my own HTML for alerts shows nothing for a cheer of 1,000 bits or more
    When Kettle_Kat cheers 1000 bits
    Then viewers see the built-in card for the whole alert
    When Kettle_Kat cheers 100 bits
    Then viewers see my card for the whole alert

  @screen @looks/pictures-show-what-viewers-get
  Scenario: The small pictures of my alerts show what viewers get
    Given my own HTML for alerts shows nothing for a raid
    When I open the Alerts page
    Then the picture of the raid alert is the built-in card
    And the picture of the cheer alert is my card
    When I change my HTML so that it shows raids
    Then the picture of the raid alert is my card

  @core @looks/mine-for-what-it-shows
  Scenario Outline: My card stays for every alert that my HTML shows
    Given my own HTML for alerts shows only alerts <that>
    When <happens>
    Then viewers see my card for the whole alert

    Examples:
      | that                       | happens                                |
      | with a second line         | SubSam pays a gifted sub forward       |
      | at the top of the screen   | Kettle_Kat cheers 100 bits             |

  @core @looks/remembered-after-a-restart
  Scenario: ShowSteward still knows after a restart
    Given my own HTML for alerts shows nothing for a raid
    When ShowSteward restarts
    And OtherStreamer raids me with 42 viewers
    Then viewers see the built-in card for the whole alert

  @core @looks/sound-alert-is-never-blank
  Scenario: A sound's small alert is never blank either
    Given my own HTML for "Sound alert" shows nothing
    When Kettle_Kat plays the sound "#airhorn"
    Then viewers see the built-in small alert from its first moment

  @screen @looks/alert-says-what-happened
  Scenario Outline: The alert's page says why viewers saw only the built-in card
    Given my HTML for "Alert card" has the trouble "<trouble>"
    And OtherStreamer raided me with 42 viewers
    When I open the raid alert
    Then the page says:
      | words                                                          |
      | OtherStreamer's raid was shown in full, with the built-in card |
      | <why>                                                          |
      | 0 to 6 seconds, the whole alert                                |
      | <next>                                                         |
    And I can press "Test in OBS"
    And <try again>
    When I press "Edit its HTML"
    Then the HTML of "Alert card" is open in the theme "My Marquee"

    Examples:
      | trouble                      | why                                                     | next                                                                               | try again                      |
      | it wasn't ready, but is now  | The HTML wasn't ready, and an alert never waits for it. | It is ready now.                                                                   | the page has no "Try it again" |
      | it hides the words of a raid | Its HTML doesn't show the words of this kind of alert   | Its next one has the built-in card too, until you change the HTML or try it again. | I can press "Try it again"     |

  @screen @looks/slow-alert-says-so
  Scenario Outline: The alert's page says that the built-in card finished it, as mine was slow
    Given my HTML for "Alert card" has the trouble "it was slow after 3 seconds, and is <now>"
    And OtherStreamer raided me with 42 viewers
    When I open the raid alert
    Then the page says:
      | words                                                                                                      |
      | OtherStreamer's raid was shown in full. Its HTML was slowing your stream, so the built-in card finished it |
      | 0 to 3 seconds                                                                                             |
      | 3 to 6 seconds, same words, same length                                                                    |
      | <next>                                                                                                     |
    And I can press "Test in OBS"
    And I can press "Edit its HTML"
    And <try again>

    Examples:
      | now      | next                                                                                          | try again                      |
      | off      | The HTML stays off until you change it or try it again.                                       | I can press "Try it again"     |
      | still on | The HTML comes back for the next alert unless the overlay turns out to be quicker without it. | the page has no "Try it again" |

  @screen @looks/try-my-alert-html-again
  Scenario: Try my alert's HTML again from the alert's page
    Given my HTML for "Alert card" has the trouble "it was slow after 3 seconds, and is off"
    And OtherStreamer raided me with 42 viewers
    When I open the raid alert
    And I press "Try it again"
    Then I am told "Your HTML is used from the next alert"
    When 5 seconds pass
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | HTML                |
      | OtherStreamer | raid  | mine for Alert card |

  @screen @looks/broken-alert-says-so
  Scenario: My alert's HTML stops half-way, and its page says so until I have read it
    Given my HTML for "Alert card" has the trouble "it stopped working after 2 seconds"
    And OtherStreamer raided me with 42 viewers
    When I open the raid alert
    Then the page says "OtherStreamer's raid was shown in full. Its HTML stopped working, so the built-in card finished it"
    When I open the Home page
    And I open the raid alert
    Then the page doesn't say "Its HTML stopped working"

  @core @looks/failed-alert-in-health
  Scenario: ShowSteward tells me about a viewer's alert, not about a test
    Given the theme "My Marquee" is on stream
    And my HTML for "Alert card" has the trouble "it doesn't show the words of a cheer"
    When I send a test cheer
    Then the health list and Diagnostics don't say "was shown in full"
    When Kettle_Kat cheers 100 bits
    Then the health list and Diagnostics say "Kettle_Kat's cheer was shown in full, with the built-in card"

  @core @looks/slow-alert-html-stays-off
  Scenario: HTML that was too slow stays off until I try it again
    Given the theme "My Marquee" is on stream
    And my HTML for "Donation" has the trouble "switched off for slowing my stream"
    When ShowSteward restarts
    And Kettle_Kat donates £5.00 on Ko-fi
    Then the alerts play with:
      | who        | alert    | HTML         |
      | Kettle_Kat | donation | the built-in |
    When I press "Try it again"
    And Kettle_Kat donates £5.00 on Ko-fi
    Then the alerts play with:
      | who        | alert    | HTML              |
      | Kettle_Kat | donation | mine for Donation |

  @core @87/old-text-alerts-layout
  Scenario: A layout from an older version has Text alerts in it
    Given the theme "My Marquee" is on stream
    And I have the layout "Main", with:
      | widget   | place       |
      | Chat     | bottom left |
      | Goal bar | top right   |
    And my theme "My Marquee" has my own HTML for "Alert card"
    When ShowSteward starts again, with Text alerts from an older version in the layout "Main"
    Then the layout "Main" has:
      | widget   | place       |
      | Chat     | bottom left |
      | Goal bar | top right   |
    And in the theme "My Marquee", "Alert card" is drawn with "my own HTML"
    And I am told nothing
