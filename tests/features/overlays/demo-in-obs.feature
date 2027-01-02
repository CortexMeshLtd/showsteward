Feature: Demo in OBS

  Background:
    Given OBS has the scenes:
      | scene    | layout |
      | Gameplay | Main   |
      | BRB      | Breaks |
      | Guests   | Guests |
      | Webcam   |        |
    And the scene on air is "Gameplay"
    And I am not live

  @core @32d/demo-in-obs
  Scenario: The demo follows the layout I have open, and puts OBS back
    When I open the layout "Breaks"
    Then the scene on air is "BRB"
    And the demo is playing in the layout "Breaks"
    And viewers hear nothing
    When I change the layout "Breaks" to have:
      | widget | Across | Down |
      | Chat   | 48     | 54   |
    Then on stream, the layout "Breaks" has:
      | widget | Across | Down |
      | Chat   | 48     | 54   |
    When I open the layout "Guests"
    Then the scene on air is "Guests"
    When I go to another page
    Then the scene on air is "Gameplay"
    And the demo isn't playing
    When I open the layout "Breaks"
    And I close ShowSteward
    Then the scene on air is "Gameplay"

  @core @overlays/demo-plays-only-my-own-alerts
  Scenario: What plays in the demo
    Given the raid alert is off
    When I open the layout "Main"
    And 1 minute passes
    Then the scene on air is "Gameplay"
    And the demo has played "a follow alert"
    And the demo has played "a chat line"
    And the demo hasn't played "a raid alert"
    When one of the demo's alerts comes on stream
    And Kettle_Kat follows me
    Then the demo's alert goes at once
    And Kettle_Kat's follow alert plays
    And viewers can hear "the follow alert"
    When Kettle_Kat's follow alert finishes
    And one of the demo's alerts comes on stream
    Then the demo is playing in the layout "Main"

  @core @overlays/demo-is-only-pretend
  Scenario: The demo counts for nothing
    Given the goal "Followers" is at 20
    And the counter "Deaths" is at 0
    And I have the rule "Back soon", with:
      | what | is                         |
      | When | The scene changes to "BRB" |
      | Then | Say "Back soon" in chat    |
    When I open the layout "Breaks"
    And 1 minute passes
    Then the demo is playing in the layout "Breaks"
    And the goal "Followers" is at 20
    And the counter "Deaths" is at 0
    And nothing of the demo is in Activity
    And the Chat panel has 0 test lines
    And nothing is said in chat
    And nothing is sent to Twitch

  @core @overlays/demo-my-own-scene-change
  Scenario: A layout in no scene plays too, and a scene I choose myself is left alone
    Given I have the layout "Spare", with:
      | widget |
      | Chat   |
    When I open the layout "Spare"
    And 1 minute passes
    Then the demo is playing in the layout "Spare"
    And the demo has played "a chat line"
    And no alert plays
    And the scene on air is "Gameplay"
    When I open the layout "Breaks"
    Then the scene on air is "BRB"
    When I switch to the scene "Webcam"
    And I go to another page
    Then the demo isn't playing
    And the scene on air is "Webcam"

  @core @overlays/demo-ends-with-another-game
  Scenario: Picking another game ends the demo of a layout it doesn't have
    Given I have these workspaces:
      | name      | layout | widgets      |
      | Minecraft | Talk   | Alerts, Text |
    And the workspaces' layouts are on these scenes:
      | workspace | layout | scenes      |
      | Minecraft | Talk   | BRB, Webcam |
    And I have the game "Minecraft", with:
      | what    | is        |
      | Layouts | Minecraft |
    And the game "Minecraft" is on stream
    When I open the layout "Talk"
    Then the demo is playing in the layout "Talk"
    When I choose the game "Default"
    Then the demo isn't playing
    And OBS draws the overlay sources of "Default" only

  @core @overlays/demo-turned-off
  Scenario: Turning the demo off and on
    When I open the layout "Breaks"
    And I turn off "Demo in OBS"
    Then the scene on air is "Gameplay"
    And the demo isn't playing
    When I turn on "Demo in OBS"
    Then the scene on air is "BRB"
    And the demo is playing in the layout "Breaks"
    When I turn off "Demo in OBS"
    And ShowSteward restarts
    Then "Demo in OBS" is off
    When I open the layout "Breaks"
    Then the scene on air is "Gameplay"
    And the demo isn't playing

  @core @overlays/demo-ends-when-live
  Scenario Outline: The demo ends at once and stays away
    When I open the layout "Breaks"
    And <something starts>
    Then the demo isn't playing
    And the scene on air is "BRB"
    When I switch to the scene "Gameplay"
    And I open the layout "Guests"
    Then the scene on air is "Gameplay"
    And the demo isn't playing

    Examples:
      | something starts     |
      | my stream starts     |
      | OBS starts recording |
      | I set off panic      |
      | I start a rehearsal  |
      | I hide my overlay    |

  @core @overlays/demo-never-while-live
  Scenario Outline: The demo never starts while I may be live, or without OBS
    When <what is so>
    And I open the layout "Breaks"
    Then the demo isn't playing
    And nothing changes in OBS

    Examples:
      | what is so                                |
      | my stream starts from another computer    |
      | OBS doesn't answer whether I am streaming |
      | OBS closes                                |

  @screen @overlays/demo-says-how-it-is
  Scenario Outline: The button says whether the demo is playing
    Given I have the layout "Breaks" open
    When <what is so>
    And I point at "Demo in OBS"
    Then the page says:
      | words   |
      | <words> |

    Examples:
      | what is so                                | words                                                                                    |
      | the scene on air is "BRB"                 | Playing in OBS now, in "BRB".                                                            |
      | I switch to the scene "Webcam"            | Playing now, but the scene OBS is on doesn't have this layout.                           |
      | the layout "Breaks" is in no scene        | It's playing, but no scene in OBS has this layout. Choose scenes for it to see it there. |
      | my stream starts                          | Not playing: you're streaming.                                                           |
      | OBS starts recording                      | Not playing: OBS is recording.                                                           |
      | I set off panic                           | Not playing: the panic button is on.                                                     |
      | I start a rehearsal                       | Not playing: a rehearsal is running.                                                     |
      | I hide my overlay                         | Not playing: a rule has hidden the overlay.                                              |
      | OBS closes                                | Not playing: OBS isn't connected.                                                        |
      | OBS doesn't answer whether I am streaming | Waiting for OBS to say whether you're streaming.                                         |
