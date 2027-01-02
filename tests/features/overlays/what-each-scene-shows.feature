Feature: Each scene shows its own layout

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
    And the scene on air is "Gameplay"

  @core @32d/scene-switch-each-source @32d/goal-and-chat-in-both
  Scenario: Both layouts are ready for the next scene, each with its own places
    Given I have the layout "Main", with:
      | widget   | Across | Down |
      | Chat     | 48     | 486  |
      | Goal bar | 1450   | 54   |
    And I have the layout "Breaks", with:
      | widget   | Across | Down |
      | Chat     | 972    | 54   |
      | Goal bar | 48     | 900  |
    When Kettle_Kat says "hello" in chat
    Then on stream, the layout "Main" has:
      | widget   | Across | Down | says              |
      | Chat     | 48     | 486  | Kettle_Kat: hello |
      | Goal bar | 1450   | 54   |                   |
    And on stream, the layout "Breaks" has:
      | widget   | Across | Down | says              |
      | Chat     | 972    | 54   | Kettle_Kat: hello |
      | Goal bar | 48     | 900  |                   |
    When I switch to the scene "BRB"
    Then the source "ShowSteward Overlay: Main" shows the layout "Main"
    And the source "ShowSteward Overlay: Breaks" shows the layout "Breaks"
    And the overlay has loaded 0 more times

  @screen @overlays/nothing-moves-on-a-scene-change
  Scenario: Chat doesn't start again when the scene changes
    Given I have the layout "Main", with:
      | widget |
      | Chat   |
    And I have the layout "Breaks", with:
      | widget |
      | Chat   |
    And these people chat:
      | who        | says    |
      | Kettle_Kat | hello   |
      | Rookwood   | hi all  |
      | NewHere    | hey     |
      | SubSam     | evening |
      | VipVera    | hiya    |
    When I switch to the scene "BRB"
    Then on stream, the layout "Main" has:
      | widget | says              |
      | Chat   | Kettle_Kat: hello |
      |        | Rookwood: hi all  |
      |        | NewHere: hey      |
      |        | SubSam: evening   |
      |        | VipVera: hiya     |
    And on stream, the layout "Breaks" has:
      | widget | says              |
      | Chat   | Kettle_Kat: hello |
      |        | Rookwood: hi all  |
      |        | NewHere: hey      |
      |        | SubSam: evening   |
      |        | VipVera: hiya     |
    And on stream, "Chat" doesn't move

  @core @32d/alerts-on-air-only
  Scenario: An alert plays once, in the scene on air
    Given I have the layout "Breaks", with:
      | widget |
      | Alerts |
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays in the layout "Main" only
    When 1 second passes
    And I switch to the scene "BRB"
    Then Kettle_Kat's follow alert plays in the layout "Breaks" only
    And Kettle_Kat's follow alert goes on from where it was
    When Kettle_Kat's follow alert finishes
    And 2 seconds pass
    And Rookwood follows me
    Then Rookwood's follow alert plays in the layout "Breaks" only

  @core @32d/no-alerts-in-breaks
  Scenario: The layout on air has no alerts
    Given there is no "Alerts" in the layout "Breaks"
    When Kettle_Kat follows me
    And I switch to the scene "BRB"
    Then nothing shows on stream
    When Kettle_Kat's follow alert finishes
    And 2 seconds pass
    And Rookwood follows me
    Then no alert plays
    And Activity says "Not shown: the Breaks layout has no alerts"
    When I replay Rookwood's follow alert
    Then I am told "The Breaks layout is on stream now and has no alerts. Change scene in OBS, or add Alerts to that layout, then try again."
    And no alert plays
    When I switch to the scene "Gameplay"
    And I replay Rookwood's follow alert
    Then Rookwood's follow alert plays in the layout "Main" only

  @screen @overlays/test-in-a-layout-without-alerts
  Scenario: Testing an alert while the layout on air has no alerts
    Given there is no "Alerts" in the layout "Breaks"
    When I switch to the scene "BRB"
    And I open the Alerts page
    And I press "Test" on "Follow"
    Then I am told "No test was played. The Breaks layout is on stream now and has no alerts. Change scene in OBS, or add Alerts to that layout, then try again."
    And nothing shows on stream

  @core @32d/effects-hidden-in-breaks
  Scenario: A command's animation in a layout that hides effects
    Given "Effects" is hidden in the layout "Breaks"
    And I have the command "!hype", with:
      | what              | is         |
      | Reply in chat     | Hype!      |
      | Play an animation | Hype burst |
    When I switch to the scene "BRB"
    And Kettle_Kat says "!hype" in chat
    Then ShowSteward says "Hype!" in chat
    And the animation "Hype burst" doesn't play
    And viewers hear nothing
    When 10 seconds pass
    And I switch to the scene "Gameplay"
    And Rookwood says "!hype" in chat
    Then ShowSteward says "Hype!" in chat
    And the animation "Hype burst" plays

  @screen @overlays/effects-hidden-said
  Scenario: Hiding what commands play, in one layout
    Given the Studio is 2560 by 1440
    And I have the layout "Breaks" open
    When I press the eye on "Effects"
    Then the page says "Hidden here: a command still replies in chat, but its animation and sound don't play."
    When I press the eye on "Effects"
    Then the page says "Animations from commands and channel rewards. Hide them in a layout where they'd get in the way."

  @core @overlays/obs-lost-for-a-moment
  Scenario Outline: ShowSteward loses touch with OBS, which is still open
    Given I have the layout "Breaks", with:
      | widget |
      | Alerts |
    And the scene "Starting Soon" has:
      | source |
      | BRB    |
    When I switch to the scene "<scene>"
    And OBS can't be reached
    And <time> seconds pass
    And Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays in the layout "Breaks" only

    Examples:
      | scene         | time |
      | BRB           | 5    |
      | BRB           | 25   |
      | Starting Soon | 5    |

  @core @overlays/alert-after-obs-has-gone
  Scenario Outline: OBS crashes, or I close it, and an alert comes in
    Given I have the layout "Breaks", with:
      | widget |
      | Alerts |
    When I switch to the scene "BRB"
    And <what happens>
    And <time> seconds pass
    And Kettle_Kat follows me
    And 10 seconds pass
    Then Activity lists Kettle_Kat's follow alert as not shown

    Examples:
      | what happens | time |
      | OBS crashes  | 25   |
      | OBS closes   | 1    |
