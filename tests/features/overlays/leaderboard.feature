Feature: The Leaderboard on stream

  @screen @65/leaderboard-page @65/coins-from-the-start
  Scenario: What a Leaderboard starts with, and how to change it
    Given my viewer points are called "Coins"
    And I have the widget "Leaderboard"
    When I open the settings of the widget "Leaderboard"
    Then the page says "The viewers with the most points."
    And my settings are:
      | setting                       | is        |
      | Currency                      | Coins     |
      | How many                      | 5         |
      | Title                         | Top Coins |
      | Show amounts                  | on        |
      | Leave out your mods           | off       |
      | Light up someone who moves up | on        |
    And I can choose these for "How many":
      | choice |
      | 3      |
      | 5      |
      | 10     |
    And I can't press "Currency"
    And the preview shows "Top Coins"
    And the preview never showed "Top points"
    And the preview shows 5 viewers, with "alexplays" first at "48,210"
    When I type "The richest" in "Title"
    And I choose "3" for "How many"
    Then the preview shows "The richest"
    And the preview shows 3 viewers, with "alexplays" first at "48,210"
    When I turn off "Show amounts"
    And I go to another page and come back
    Then my settings are:
      | setting  | is          |
      | How many | 3           |
      | Title    | The richest |
    And the preview doesn't show "48,210"

  @core @overlays/who-is-on-the-leaderboard @65/leaderboard-keeps-up
  Scenario: Who is on the Leaderboard, and who is lit for moving up
    Given I am not live
    And I have the widget "Leaderboard"
    And these people have Coins:
      | who                      | has  |
      | me                       | 5000 |
      | a bot that earns nothing | 900  |
      | Kettle_Kat               | 500  |
      | Rookwood                 | 400  |
    When 3 seconds pass
    And I give ModMina 900 Coins
    And ModMina says "hello" in chat
    Then on stream, "Leaderboard" has:
      | who        | has |
      | ModMina    | 900 |
      | Kettle_Kat | 500 |
      | Rookwood   | 400 |
    When I change the widget "Leaderboard" to have:
      | what                | is |
      | Leave out your mods | on |
    And 3 seconds pass
    And I give Rookwood 100 Coins
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 500 |
    When 3 seconds pass
    And I give Rookwood 1 Coins
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Rookwood   | 501 |
      | Kettle_Kat | 500 |
    And on stream, "Rookwood" is lit
    When 3 seconds pass
    Then on stream, "Rookwood" isn't lit

  @core @overlays/leaderboard-doesnt-flicker
  Scenario: Many changes at once make one change on stream, and whoever has spent everything leaves
    Given I am not live
    And I have the widget "Leaderboard", with:
      | what                          | is  |
      | Light up someone who moves up | off |
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 500 |
      | Rookwood   | 100 |
    When 3 seconds pass
    And I give Rookwood 500 Coins
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Rookwood   | 600 |
      | Kettle_Kat | 500 |
    And on stream, "Rookwood" isn't lit
    When I give Kettle_Kat 10 Coins 10 times
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Rookwood   | 600 |
      | Kettle_Kat | 500 |
    When 3 seconds pass
    Then on stream, "Leaderboard" has changed 1 time
    And on stream, "Leaderboard" has:
      | who        | has |
      | Rookwood   | 600 |
      | Kettle_Kat | 600 |
    When 3 seconds pass
    And Rookwood spends 600 Coins
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Kettle_Kat | 600 |

  @core @overlays/leaderboard-currency-deleted
  Scenario: The Leaderboard's currency is deleted, everyone is reset, and viewer points go off
    Given I am not live
    And my viewer points are called "Coins"
    And I have the currency "Gems"
    And Kettle_Kat has 500 Coins
    And I have the widget "Leaderboard", with:
      | what     | is   |
      | Currency | Gems |
    When I delete the currency "Gems"
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Kettle_Kat | 500 |
    And on stream, "Leaderboard" says "Top Coins"
    When 3 seconds pass
    And I reset everyone's Coins
    Then on stream, "Leaderboard" is empty
    When 3 seconds pass
    And I give Kettle_Kat 500 Coins
    Then on stream, "Leaderboard" has:
      | who        | has |
      | Kettle_Kat | 500 |
    When I turn off "Viewer points"
    Then on stream, "Leaderboard" is empty

  @screen @overlays/nobody-has-coins-yet
  Scenario Outline: The Leaderboard before anyone has any points
    Given my viewer points are called "Coins"
    And I have the currency "Gems"
    And I have the widget "Leaderboard", with:
      | what     | is         |
      | Currency | <currency> |
    When my overlay opens in OBS
    Then on stream, "Leaderboard" says "Nobody has any <currency> yet"

    Examples:
      | currency |
      | Coins    |
      | Gems     |

  @core @real-overlay @65/themes-on-both
  Scenario Outline: Long names and big amounts fit the Heist card and the Leaderboard in <theme>
    Given I have the theme "Cosy Corner"
    And the theme "<theme>" is on stream
    And I have the layout "Main", with:
      | widget      | Across | Down |
      | Leaderboard | 48     | 54   |
      | Heist card  | 1330   | 54   |
    And these people have Coins:
      | who                       | has        |
      | Wilhelmina_of_Wharfedale  | 1234567890 |
      | MWMWMWMWMWMWMWMWMWMWMWMWM | 987654321  |
    And a heist has 30 seconds left to join, with:
      | crew                      | put in |
      | Bartholomew_Featherstone  | 5000   |
      | WMWMWMWMWMWMWMWMWMWMWMWMW | 5000   |
    Then on stream, these are drawn in the theme "<look>":
      | what        |
      | Heist card  |
      | Leaderboard |
    And nothing reaches out of "Leaderboard" on stream
    And all the words of "Leaderboard" are easy to read on stream
    And nothing reaches out of "Heist card" on stream
    And all the words of "Heist card" are easy to read on stream
    When the heist ends with:
      | who                       | won   |
      | Bartholomew_Featherstone  | 10000 |
      | WMWMWMWMWMWMWMWMWMWMWMWMW | 10000 |
    Then nothing reaches out of "Heist card" on stream
    And all the words of "Heist card" are easy to read on stream

    Examples:
      | theme         | look          |
      | Marquee       | Marquee       |
      | Clean         | Clean         |
      | Neon          | Neon          |
      | Blueprint     | Blueprint     |
      | Stained glass | Stained glass |
      | Cosy Corner   | Cosy          |
