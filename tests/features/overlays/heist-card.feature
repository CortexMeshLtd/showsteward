Feature: The Heist card on stream

  @screen @65/add-heist-card-and-leaderboard @9g/add-three-widgets
  Scenario: Add a Heist card, a Leaderboard and an emote wall to a layout
    Given I have the layout "Main" open
    When I open "Add widget"
    Then these say:
      | what              | says           |
      | Event list        |                |
      | Top of the stream |                |
      | Emote wall        | one per layout |
    When I choose "Heist card"
    Then I am told "Heist card added at the top right. It shows only while a heist runs."
    And "Heist card" is at the top right of the canvas
    When I open "Add widget"
    And I choose "Leaderboard"
    Then I am told "Leaderboard added at the top right"
    And "Leaderboard" is at the top right of the canvas
    When I open "Add widget"
    And I choose "Emote wall"
    Then I am told "Emote wall added across the whole canvas"
    When I open "Add widget"
    Then I can't press "Heist card", as "already in this layout"
    And I can't press "Emote wall", as "already in this layout"
    And I can press "Leaderboard"

  @screen @65/heist-card-page @65/heist-card-settings
  Scenario: What a Heist card starts with, and how to change it
    Given my viewer points are called "Coins"
    And I have the widget "Heist card"
    When I open the settings of the widget "Heist card"
    Then the page says "The crew, the countdown, then who got away. Only on stream while a heist runs."
    And my settings are:
      | setting             | is                 |
      | Title               | Heist              |
      | Show who joins      | on                 |
      | Names at most       | 6                  |
      | Show amounts        | on                 |
      | How to join         | !heist 100 to join |
      | Show the result for | 10 seconds         |
    And I can choose these for "Names at most":
      | choice |
      | 4      |
      | 6      |
      | 8      |
      | 10     |
    And I can press "Games" on "The game itself"
    And the preview shows:
      | words                             |
      | mossy_owl, 200 |
      | alexplays, 1,000 |
      | tin_can_tom, 500 |
      | 3 in the crew · 1,700 Coins in    |
    When I type "The big job" in "Title"
    And I type "Type !heist 50" in "How to join"
    And I turn off "Show amounts"
    Then the preview shows:
      | words                             |
      | The big job                       |
      | Type !heist 50                    |
      | mossy_owl, alexplays, tin_can_tom |
    And the preview doesn't show "1,000"
    When I turn off "Show who joins"
    Then the preview shows "3 in the crew · 1,700 Coins in"
    And the preview doesn't show "alexplays"

  @screen @overlays/heist-card-changes-kept
  Scenario: The result shows for longer, the words are emptied, and it is still so when I come back
    Given I have the settings of the widget "Heist card" open
    When I choose "20 seconds" for "Show the result for"
    And I press "Look closer"
    And I press "Play a pretend heist"
    And 31 seconds pass
    Then the preview shows "3 got away"
    When 1 second passes
    Then the preview doesn't show "3 got away"
    When I press "Close"
    And I type "" in "Title"
    And I type "" in "How to join"
    And I turn off "Show amounts"
    And I turn off "Show who joins"
    And I go to another page and come back
    Then my settings are:
      | setting             | is         |
      | Title               |            |
      | How to join         |            |
      | Show amounts        | off        |
      | Show who joins      | off        |
      | Show the result for | 20 seconds |
    And the preview doesn't show "Heist"
    And the preview doesn't show "to join"

  @screen @overlays/more-names-than-fit
  Scenario Outline: A crew bigger than the names the card shows
    Given I have the widget "Heist card", with:
      | what          | is     |
      | Names at most | <most> |
    And I am live
    When 20 people join a heist
    Then on stream, "Heist card" shows the <most> who joined last
    And on stream, "Heist card" says "and <rest> more"

    Examples:
      | most | rest |
      | 4    | 16   |
      | 6    | 14   |
      | 10   | 10   |

  @screen @65/pretend-heist
  Scenario: Play a pretend heist, which touches nothing real
    Given my viewer points are called "Coins"
    And I have the settings of the widget "Heist card" open
    When I press "Look closer"
    And I press "Play a pretend heist"
    Then the preview shows "1 in the crew · 500 Coins in"
    And the page says "A pretend heist plays here only: no Coins move and nothing is said in chat."
    When 8 seconds pass
    Then the preview shows "6 in the crew · 2,300 Coins in"
    And the time left pulses
    When 4 seconds pass
    Then the preview shows:
      | words                |
      | 3 got away           |
      | alexplays +2,000     |
      | Rookwood +600        |
      | mossy_owl +400       |
      | tin_can_tom caught   |
      | DeeDeeBricks caught  |
      | new_neighbour caught |
    When 10 seconds pass
    Then the preview doesn't show "3 got away"
    When 2 seconds pass
    Then the preview shows "3 in the crew · 1,700 Coins in"
    And ShowSteward isn't asked to do anything

  # Rookwood joins in the last second there is, and the card has the newest first.
  @core @overlays/heist-comes-on-stream @65/real-heist-in-obs
  Scenario Outline: A heist on the card, from the first to join until the result has shown
    Given I am live
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 500 |
    And the viewer game "Heist" is on
    And the viewer game "Heist" has:
      | what              | is |
      | Seconds to gather | 60 |
    And the heist ends with:
      | who        | takes home |
      | Kettle_Kat | <Kettle>   |
      | Rookwood   | caught     |
    And I have the widget "Heist card", with:
      | what                | is         |
      | Show the result for | 10 seconds |
    When Kettle_Kat says "!heist 100" in chat
    And 59 seconds pass
    And Rookwood says "!heist 200" in chat
    And 1 second passes
    Then ShowSteward says "The crew of 2 heads for the vault..." in chat
    And on stream, "Heist card" has:
      | crew       | put in |
      | Rookwood   | 200    |
      | Kettle_Kat | 100    |
    When 3 seconds pass
    Then on stream, "Heist card" has:
      | crew       | result   |
      | Kettle_Kat | <Kettle> |
      | Rookwood   | caught   |
    When 9 seconds pass
    Then on stream, "Heist card" has:
      | crew       | result   |
      | Kettle_Kat | <Kettle> |
      | Rookwood   | caught   |
    When 1 second passes
    Then on stream, "Heist card" isn't showing

    Examples:
      | Kettle |
      | 200    |
      | caught |

  @core @overlays/next-heist-after-the-result
  Scenario: No new heist while the last result shows, and then one with a new crew
    Given I am live
    And chatting earns nothing
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | VipVera    | 500 |
    And the viewer game "Heist" is on
    And the viewer game "Heist" has:
      | what                   | is |
      | Minutes between heists | 0  |
    And I have the widget "Heist card", with:
      | what                | is         |
      | Show the result for | 10 seconds |
    When the heist ends with:
      | who        | takes home |
      | Kettle_Kat | caught     |
    And VipVera says "!heist 100" in chat
    Then on stream, "Heist card" has:
      | crew       | result |
      | Kettle_Kat | caught |
    And VipVera has 500 Coins
    When 10 seconds pass
    And VipVera says "!heist 100" in chat
    Then on stream, "Heist card" has:
      | crew    | put in |
      | VipVera | 100    |
    And VipVera has 400 Coins

  @screen @overlays/heist-crew-and-countdown
  Scenario Outline: What the card says while a crew gathers, at the last call and at the end
    Given I have the widget "Heist card"
    And a heist has 45 seconds left to join, with:
      | crew       | put in |
      | Kettle_Kat | 100    |
      | Rookwood   | 200    |
    When my overlay opens in OBS
    Then on stream, "Heist card" says "Gathering a crew"
    And on stream, "Heist card" says "2 in the crew · 300 Coins in"
    And on stream, "Heist card" says "0:45"
    When 1 second passes
    Then on stream, "Heist card" says "0:44"
    When 33 seconds pass
    Then on stream, "Heist card" says "Gathering a crew"
    When 1 second passes
    Then on stream, "Heist card" says "Last call"
    And the time left pulses
    When the heist ends with:
      | who        | takes home |
      | Kettle_Kat | <Kettle>   |
      | Rookwood   | caught     |
    Then on stream, "Heist card" says "<says>"
    And on stream, "Heist card" has:
      | crew       | result   |
      | Kettle_Kat | <listed> |
      | Rookwood   | caught   |

    Examples:
      | Kettle | says            | listed |
      | 200    | 1 got away      | 200    |
      | caught | Nobody got away | caught |

  @core @overlays/heist-after-obs-comes-back
  Scenario: OBS opens again in the middle of a heist
    Given I have the widget "Heist card"
    And a heist has 45 seconds left to join, with:
      | crew       | put in |
      | Kettle_Kat | 100    |
      | Rookwood   | 200    |
    When OBS closes
    And 10 seconds pass
    And OBS opens
    Then on stream, "Heist card" has:
      | crew       | put in |
      | Rookwood   | 200    |
      | Kettle_Kat | 100    |
    And on stream, the countdown of "Heist card" ends when the heist does

  @core @overlays/names-covered-on-points-widgets
  Scenario: A name with a swear word is covered on both widgets
    Given I am live
    And the viewer game "Heist" is on
    And "Cover swear words" is on
    And I have the widget "Heist card"
    And I have the widget "Leaderboard"
    And a viewer with a swear word in their name has the most Coins of all
    When that viewer says "!heist 100" in chat
    Then on stream, "Heist card" says "A viewer"
    And on stream, "Leaderboard" says "A viewer"
    And viewers don't see the swear word
