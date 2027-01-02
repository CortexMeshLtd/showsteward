Feature: Choosing a look and my alerts in setup

  @screen @47/four-themes-drawn @setup/looks-for-a-kind-of-game @setup/picked-look-waits @setup/look-not-changed @setup/look-problem-back
  Scenario: I look round and pick one, and nothing changes until I continue
    Given the theme "Marquee" is on stream
    When I come to "Choose a look" in setup
    Then these looks are drawn, each with an alert and a chat line:
      | look    |
      | Marquee |
      | Clean   |
      | Neon    |
      | Cosy    |
    And "Marquee" is chosen
    When I press "Horror"
    Then these looks are drawn, each with an alert and a chat line:
      | look       |
      | Night tape |
      | Bramble    |
    And the page says "Marquee is the one picked."
    When I choose "Night tape"
    Then "Night tape" is chosen
    And ShowSteward isn't asked to do anything
    When my disk is full
    And I press "Continue"
    Then the page says "Your theme was not changed"
    And I can press:
      | button         |
      | Try again      |
      | Skip this step |
    When I press "Back"
    Then setup is at "Choose a look"
    And "Night tape" is chosen

  @screen @47/own-theme-shown-first @setup/own-theme-stays
  Scenario: My own theme comes first, and stays when I continue
    Given I have the theme "Harbour lights"
    And the theme "Harbour lights" is on stream
    When I come to "Choose a look" in setup
    Then "Harbour lights" is the first card
    And "Harbour lights" is chosen
    And the page says "Harbour lights is yours, and stays in use unless you pick another."
    When I press "Continue"
    Then setup is at "Choose your alerts"
    And ShowSteward isn't asked to "Use this theme"

  @screen @setup/v1-theme-first
  Scenario: The theme I brought from Intermission V1 is offered first
    Given I brought everything across from Intermission V1
    When I come to "Choose a look" in setup
    Then "Intermission" is the first card
    And "Intermission" is chosen
    And "Intermission" says "From V1"

  @core @setup/look-goes-on-stream @setup/skipping-alerts-leaves-them-on @47/alert-off-at-once
  Scenario: The look I pick goes on stream with its alerts, and their switches stay as they were
    Given the theme "Marquee" is on stream
    And the cheer alert is off
    When I choose the look "Neon" in setup
    And I skip the Alerts step
    Then the theme "Neon" is on stream
    And each of my alerts is on or off as it was before
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    And it looks as the theme "Neon" has it
    When Kettle_Kat's follow alert finishes
    And I turn off the follow alert
    And Rookwood follows me
    Then Rookwood's follow alert doesn't play

  @screen @47/theme-moves-alerts @setup/off-alert-cant-be-played @setup/alert-switch-after-back @setup/keyboard-goes-alert-by-alert
  Scenario: The alerts are drawn in my look, and I switch one off and on again
    Given the theme "Neon" is on stream
    When I come to "Choose your alerts" in setup
    Then every alert is drawn as the theme "Neon" has it
    And the page says "They look and sound as Neon has them."
    And "Cheer" is on
    And the keyboard goes through these in order:
      | what                               |
      | Play the Follow alert in OBS       |
      | Follow alert on                    |
      | Play the Subscription alert in OBS |
      | Subscription alert on              |
    When I turn off "Cheer"
    Then I can't press "Play the Cheer alert in OBS", as "Switch it on to play it"
    When I press "Continue"
    And I press "Back"
    Then "Cheer" is off
    When I turn on "Cheer"
    Then I can press "Play the Cheer alert in OBS"

  @core @47/six-kinds-in-obs
  Scenario Outline: Playing an alert shows my look's own, on stream only
    Given the theme "Neon" is on stream
    And my overlay is open in OBS
    When I play the alert "<alert>" in setup
    Then the alert "<alert>" of the theme "Neon" plays, with its sound
    And nothing is sent to Twitch
    And everything of mine is as it was

    Examples:
      | alert        |
      | Follow       |
      | Subscription |
      | Gift subs    |
      | Cheer        |
      | Raid         |
      | Donation     |

  @screen @47/play-says-why-not @setup/play-names-the-scene
  Scenario Outline: Play says why nothing showed
    Given OBS is like this: "<how it is>"
    And setup is at "Choose your alerts"
    When I press "Play the Follow alert in OBS"
    Then I am told:
      | words  |
      | <told> |

    Examples:
      | how it is                                          | told                                                                                                    |
      | the scene on air has the overlay                   | Playing the Follow alert in OBS                                                                         |
      | OBS is closed                                      | Nothing played: OBS is not connected                                                                    |
      | no scene has ShowSteward's sources                 | Nothing played: ShowSteward Overlay is not in OBS yet                                                   |
      | the overlay is in OBS but its page isn't running   | Nothing played: the overlay is not open in OBS                                                          |
      | the scene on air, Just talking, has no overlay     | "Just talking" is on stream now and has no overlay, so nothing on it can be seen or heard.                  |

  @core @setup/unplayed-test-never-comes-late
  Scenario: An alert that couldn't play doesn't come up later
    Given my overlay is open in OBS
    And OBS closes
    When I play the alert "Follow" in setup
    And OBS opens
    Then my overlay is open in OBS
    And no alert plays

  @by-hand @to-build @setup/alerts-look-right-in-real-obs
  Scenario: The alerts look and sound right in my own OBS
    Given my real OBS shows a scene with ShowSteward Overlay
    When I play "Follow" and "Raid" in setup with "Neon", and again with "Cosy"
    Then each shows and sounds as its picture in setup promised
