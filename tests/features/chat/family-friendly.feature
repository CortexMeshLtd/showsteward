Feature: Family friendly, all in one switch

  Background:
    Given I am signed in to Twitch

  @core @49/automod-on-twitch @chat/family-friendly-off
  Scenario: One switch does everything, and puts everything back
    Given AutoMod is at "level 3" on Twitch
    And "Links" is on
    When I set "AutoMod" to "Level 1: a little"
    Then AutoMod is at "level 1" on Twitch
    And I am told "AutoMod is at level 1"
    When I turn on "Family friendly"
    Then my settings are:
      | setting           | is |
      | Swearing          | on |
      | Links             | on |
      | Capitals          | on |
      | Emote spam        | on |
      | Cover swear words | on |
    And AutoMod is at "level 3" on Twitch
    And the word "[the strongest swear words]" is blocked on Twitch
    When I turn off "Capitals"
    And I turn off "Cover swear words"
    And I press "Put it back on"
    Then "Capitals" is on
    And "Cover swear words" is on
    When I turn off "Family friendly"
    Then my settings are:
      | setting           | is  |
      | Swearing          | off |
      | Links             | on  |
      | Capitals          | off |
      | Emote spam        | off |
      | Cover swear words | off |
    And AutoMod is at "level 1" on Twitch
    And the word "[the strongest swear words]" isn't blocked on Twitch

  @core @49/own-blocked-word-stays @chat/what-i-changed-since-stays
  Scenario: What I changed myself since stays when I turn it off
    Given "Family friendly" is on
    When I set "AutoMod" to "Level 4: the most"
    And I unblock the word "[one of its words]"
    And I block the word "[one of its words]"
    And I turn off "Family friendly"
    Then AutoMod is at "level 4" on Twitch
    And the word "[one of its words]" is blocked on Twitch
    And the word "[the rest of its words]" isn't blocked on Twitch
    And my settings are:
      | setting    | is  |
      | Swearing   | off |
      | Links      | off |
      | Capitals   | off |
      | Emote spam | off |

  @core @chat/automod-never-made-less-strict
  Scenario Outline: AutoMod is never made less strict
    Given AutoMod is at "<before>" on Twitch
    When I turn on "Family friendly"
    Then AutoMod is at "<after>" on Twitch
    When I turn off "Family friendly"
    Then AutoMod is at "<before>" on Twitch

    Examples:
      | before                               | after                                |
      | off                                  | level 3                              |
      | level 4                              | level 4                              |
      | my own mix: bullying 4, swearing 1   | my own mix: bullying 4, swearing 3   |

  @core @49/family-friendly-without-twitch
  Scenario: Without Twitch it does what it can, and the rest as soon as Twitch is there
    Given I disconnected Twitch
    When I turn on "Family friendly"
    Then my settings are:
      | setting           | is |
      | Swearing          | on |
      | Links             | on |
      | Capitals          | on |
      | Emote spam        | on |
      | Cover swear words | on |
    And these say:
      | what          | says                                                                    |
      | AutoMod       | Twitch is not connected. ShowSteward does this as soon as it is.       |
      | Blocked words | Twitch is not connected. ShowSteward does this as soon as it is.       |
    When I sign in to Twitch as "comedymonkey"
    Then AutoMod is at "level 3" on Twitch
    And the word "[the strongest swear words]" is blocked on Twitch

  @core @chat/family-friendly-permission
  Scenario: What Twitch has not allowed waits for me, and is then done straight away
    Given AutoMod is at "level 1" on Twitch
    And Twitch has not let ShowSteward "Blocked words and AutoMod"
    When I turn on "Family friendly"
    Then AutoMod is at "level 1" on Twitch
    And "AutoMod" says "Twitch has not given ShowSteward permission to change how strict AutoMod is yet."
    When I let ShowSteward "Blocked words and AutoMod" on Twitch
    Then AutoMod is at "level 3" on Twitch

  @core @chat/twitch-failed-tried-again
  Scenario: What Twitch didn't answer is tried again by itself
    Given AutoMod is at "level 1" on Twitch
    And Twitch doesn't answer
    When I turn on "Family friendly"
    Then AutoMod is at "level 1" on Twitch
    When Twitch answers again
    And 1 minute passes
    Then AutoMod is at "level 3" on Twitch

  @core @chat/half-way-then-switched-off
  Scenario: Closed half way, it loses nothing and still takes off only its own words
    Given the word "spoiler" is blocked on Twitch
    When I turn on "Family friendly"
    And ShowSteward restarts, half way through blocking its words
    Then the word "[the strongest swear words]" is blocked on Twitch
    When I turn off "Family friendly"
    Then the word "[the strongest swear words]" isn't blocked on Twitch
    And the word "spoiler" is blocked on Twitch

  @core @chat/family-friendly-on-and-off-quickly
  Scenario: Pressed on and off quickly, it ends as I left it
    Given AutoMod is at "level 1" on Twitch
    When I turn on "Family friendly"
    And I turn off "Family friendly"
    Then AutoMod is at "level 1" on Twitch
    And the word "[the strongest swear words]" isn't blocked on Twitch

  @screen @chat/family-friendly-lines
  Scenario: The card says when somebody has undone a part of it
    Given AutoMod is at "level 1" on Twitch
    And "Family friendly" is on
    When I open the Chat filters page
    Then these are ticked:
      | line                                             |
      | All four filters below are on                    |
      | Swear words are covered on stream                |
      | Twitch's AutoMod is at level 3 or higher         |
      | The strongest words are on Twitch's blocked list |
    And the page says "Yours was level 1 before family friendly."
    And the page says "from family friendly"
    When I turn off "Capitals"
    Then the page says "You have switched a filter off since"
    And I can press "Put it back on"
    When I press "Put it back on"
    Then the page says "All four filters below are on"
    When AutoMod is at "level 1" on Twitch
    And 1 minute passes
    And I go to another page and come back
    Then the page says "Twitch's AutoMod has been made less strict since"
    And I can press "Put it back on"

  @screen @chat/family-friendly-waits-for-twitch
  Scenario Outline: The card says what Twitch still stands in the way of
    Given <the case>
    And "Family friendly" is on
    When I open the Chat filters page
    And 30 seconds pass
    Then the page says "Twitch's AutoMod is at level 3 or higher"
    And the page says "<why>"
    And I can press "<button>"

    Examples:
      | the case                                                          | why                                                                              | button          |
      | Twitch doesn't answer                                             | Twitch didn't answer. Try again.                                                 | Try again       |
      | I disconnected Twitch                                             | Twitch is not connected. ShowSteward does this as soon as it is.                 | Try again       |
      | Twitch has not let ShowSteward "Blocked words and AutoMod"        | Twitch has not given ShowSteward permission to change how strict AutoMod is yet. | Allow on Twitch |
