Feature: A goal bar that follows my goal on Twitch

  @screen @9f/goal-bar-permission
  Scenario: The settings ask for permission, say which goal the bar follows, and keep my own goal
    Given my follower goal on Twitch is "Road to 500", at 412 of 500
    And Twitch has not let ShowSteward "Creator goals"
    And I have the settings of the widget "Goal bar" open
    When I set "Name" to "New chair"
    And I set "Target" to "200"
    And I choose "From Twitch's goal" for "What it follows"
    Then the page says "ShowSteward can't see your goals yet"
    And I can press "Allow it on Twitch"
    When I press "Look closer"
    Then the page says "Hidden until ShowSteward can read your goals"
    When I press the key "Esc"
    And I let ShowSteward "Creator goals" on Twitch
    Then the page says:
      | words         |
      | Follower goal |
      | Road to 500   |
      | 412 of 500    |
    When I choose "Its own target" for "What it follows"
    Then "Name" has the words "New chair"
    And "Target" is set to "200"

  @core @9f/goal-bar-follows-twitch
  Scenario Outline: The bar moves on with the goal, and does what I chose when it ends
    Given my follower goal on Twitch is "Road to 500", at 412 of 500
    And my goal bar follows it, and when none is running: "<choice>"
    When Kettle_Kat follows me
    And my follower goal on Twitch is at 413 of 500
    Then on stream, "Goal bar" says "413 of 500"
    When my follower goal on Twitch ends
    Then on stream, "Goal bar" <does this>
    When ShowSteward restarts
    Then on stream, "Goal bar" <does this>

    Examples:
      | choice        | does this         |
      | Hide          | isn't showing     |
      | Keep the last | says "413 of 500" |

  @core @show/other-channels-goal-never-shows
  Scenario: Another channel's goal never shows on my stream
    Given I signed in to Twitch as "comedymonkey"
    And my follower goal on Twitch is "Road to 500", at 412 of 500
    And my goal bar follows it, and when none is running: "Keep the last"
    When my follower goal on Twitch ends
    And I sign in to Twitch as "OtherStreamer"
    Then viewers don't see "412 of 500"
    And viewers don't see "Road to 500"

  @by-hand @to-build @show/real-goal-on-stream
  Scenario: A real stream and a real goal, from going live to ending it
    Given I am signed in to Twitch, with a follower goal running in my Creator Dashboard
    And my goal bar in OBS follows it
    When I go live
    Then the top bar says LIVE within about a minute
    When somebody follows me
    Then the bar in OBS and my Creator Dashboard say the same number
    When I end the stream 5 minutes after starting it
    Then the top bar stops saying LIVE, and not before
