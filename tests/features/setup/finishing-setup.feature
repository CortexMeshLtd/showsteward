Feature: The end of setup, and trying it out

  @screen @45/finish-what-is-set-up @setup/finish-counts-what-is-on @setup/hidden-overlay-is-noticed @setup/shown-overlay-is-ready-again @45/open-dashboard-finishes
  Scenario: Finish shows what I set up, and notices what changes in OBS
    Given I am signed in to Twitch as "comedymonkey"
    And the scenes "Gameplay" and "BRB" in OBS have ShowSteward's sources
    And my overlay is open in OBS
    And 14 of my 24 alerts are on
    And I have 35 commands of my own, with no link yet for "!socials"
    And I have done the Alerts and Commands steps
    And I skipped the Theme and Music steps
    When I come to the Finish page
    Then the page says "You are ready to go live"
    And these say:
      | what     | says                                    |
      | Twitch   | Signed in as comedymonkey               |
      | OBS      | sources in BRB, Gameplay                |
      | Theme    | Not chosen · Marquee for now            |
      | Alerts   | 14 of 24 switched on                    |
      | Commands | 35 commands · !socials needs your link  |
      | Music    | Not chosen                              |
      | Show what another app is playing | Not chosen      |
    When the source "ShowSteward Overlay" is hidden in the scene "BRB"
    Then the page says "Nearly ready to go live"
    And "OBS" says "ShowSteward Overlay is hidden in BRB"
    When the source "ShowSteward Overlay" isn't hidden in the scene "BRB"
    Then the page says "You are ready to go live"
    When I press "Open the dashboard"
    Then the dashboard opens
    And the dashboard has no "Setup isn't finished"

  @screen @setup/ready-needs-twitch-and-obs @setup/overlay-in-a-browser-is-not-obs
  Scenario Outline: Ready to go live means Twitch and OBS are both ready
    Given I <am> signed in to Twitch
    And OBS is like this: "<obs>"
    When I come to the Finish page
    Then the page says "<heading>"

    Examples:
      | am     | obs                                                                      | heading                  |
      | am     | the scene on air has both of ShowSteward's sources, and they are running | You are ready to go live |
      | am not | the scene on air has both of ShowSteward's sources, and they are running | Nearly ready to go live  |
      | am     | OBS is closed                                                            | Nearly ready to go live  |
      | am     | no scene has ShowSteward's sources                                       | Nearly ready to go live  |
      | am     | no scene has ShowSteward's sources, and my browser has my overlay open   | Nearly ready to go live  |

  @screen @setup/set-up-comes-back-to-finish
  Scenario: Setting up something from Finish comes back to Finish
    Given I skipped the Theme and Music steps
    And OBS is closed
    And I have come to the Finish page
    When I press "Set up" on "Theme"
    And I press "Back"
    Then setup is at "Nearly ready to go live"
    When I press "Set up" on "Theme"
    And I press "Skip this step"
    Then setup is at "Nearly ready to go live"
    When I press "Set up" on "Theme"
    And I press "Continue"
    Then setup is at "Nearly ready to go live"

  @screen @setup/brought-across-row @setup/review-what-came-across
  Scenario: Everything I brought from other apps is one row
    Given I have done the Alerts and Commands steps
    And I brought everything across from Firebot
    And I brought everything across from Intermission V1
    When I open "Welcome back"
    Then the row "Brought across" names Firebot and Intermission V1, and what came from each
    When I come to the Finish page
    Then the row "Brought across" names Firebot and Intermission V1, and what came from each
    When I press "Review" on "Brought across"
    Then the Studio opens
    And the page lists what came across, and "Left behind" what didn't, each with why

  @screen @45/finish-try-it @setup/check-obs-says @setup/play-a-track
  Scenario: I try it all out with everything ready
    Given OBS is like this: "the scene on air has both of ShowSteward's sources, and they are running"
    And "Paperweight Waltz" is up next
    And I have come to the Finish page
    When I press "Test alert"
    Then I am told "Test alert sent. Look at the OBS preview."
    When I press "Check OBS"
    Then I am told "OBS is connected. Both sources are responding."
    When I press "Play"
    Then I am told "Playing Paperweight Waltz"
    And I can press "Pause"

  @screen @45/finish-without-obs
  Scenario: I play a track before OBS is set up
    Given OBS is like this: "no scene has ShowSteward's sources"
    And "Paperweight Waltz" is up next
    And I have come to the Finish page
    When I press "Play"
    Then the page says "Nearly ready to go live"
    And I am told "Playing Paperweight Waltz"
    And I am told "Only you hear it. Your viewers do not, as it is not reaching OBS or is not labelled for stream."

  @screen @setup/overlay-not-answering
  Scenario: Check OBS says when the overlay isn't answering
    Given OBS is like this: "the overlay is in OBS but its page isn't running"
    And I have come to the Finish page
    When I press "Check OBS"
    Then I am told "ShowSteward Overlay is in OBS, but it is not answering."

  @screen @setup/try-it-says-why-not
  Scenario Outline: A button I can't press says why
    Given OBS is like this: "<obs>"
    And my music is like this: "<music>"
    When I come to the Finish page
    Then I can't press "<button>", as "<why>"

    Examples:
      | obs                                                                      | music                                             | button     | why                                                       |
      | the scene on air has no overlay                                          | there is a song to play                           | Test alert | Open OBS on a scene with ShowSteward Overlay in it first. |
      | OBS is closed                                                            | there is a song to play                           | Check OBS  | Open OBS first. ShowSteward connects to it by itself.     |
      | the scene on air has both of ShowSteward's sources, and they are running | there is none at all, starter music included      | Play       | Add some music first.                                     |
      | the scene on air has both of ShowSteward's sources, and they are running | every song I have is on a drive that is unplugged | Play       | None of your music can play just now.                     |

  @screen @setup/test-alert-reaches-obs
  Scenario: The test alert really shows in OBS
    Given my overlay is open in OBS
    And I have come to the Finish page
    When I press "Test alert"
    Then viewers see the test alert
    And nothing is sent to Twitch

  @by-hand @to-build @setup/heard-and-seen-in-real-obs
  Scenario: I hear and see it in my own OBS
    Given setup is at the Finish page with my real OBS open
    When I press "Test alert" and then "Play"
    Then I see the alert in OBS's preview and hear it
    And I hear the track

  @screen @setup/finish-names-my-music
  Scenario: Finish names where my music is, and the apps it shows
    Given my music is in 4 folders and on my Plex server "Attic"
    And ShowSteward shows what Spotify and Pretzel are playing
    When I come to the Finish page
    Then these say:
      | what                             | says                       |
      | Music                            | 4 folders and Plex "Attic" |
      | Show what another app is playing | Spotify and Pretzel        |
