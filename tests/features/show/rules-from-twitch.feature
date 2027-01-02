Feature: Rules that listen to Twitch, and change things there

  @screen @9f/ten-new-triggers @9f/goal-and-sub-triggers @9f/four-twitch-actions
  Scenario: What happens on Twitch can start a rule, and a rule can change things on Twitch
    Given I have a new rule open
    When I press "Add a trigger"
    Then the triggers to choose from have these among others:
      | group   | choice                                 | mark |
      | Viewers | Someone shares a watch streak          | New  |
      | Viewers | Someone upgrades a gifted or Prime sub | New  |
      | Viewers | Someone pays a gifted sub forward      | New  |
      | Viewers | Someone shares a new bits badge        | New  |
      | Viewers | A mod shares their mod anniversary     | New  |
      | Twitch  | Another channel shouts you out         | New  |
      | Twitch  | The title or category changes          | New  |
      | Twitch  | A Twitch goal starts                   | New  |
      | Twitch  | A Twitch goal moves on                 | New  |
      | Twitch  | A Twitch goal ends                     | New  |
    When I choose "The title or category changes"
    Then I can choose these for "Watch":
      | choice   |
      | Title    |
      | Category |
      | Either   |
    And "This trigger gives:" says "{title} {category} {old_category} {old_title}"
    When I press "Add a trigger"
    And I choose "A Twitch goal moves on"
    Then I can choose these for "Which goal":
      | choice        |
      | Any goal      |
      | Followers     |
      | Subs          |
      | New subs      |
      | Bits          |
      | New cheerers  |
    And "A Twitch goal moves on" says "Gives {goal}, {current} and {target}. Goals are made on Twitch, in your Creator Dashboard."
    When I press "Add a trigger"
    And I choose "Someone upgrades a gifted or Prime sub"
    Then I can choose these for "Which kind of sub was upgraded":
      | choice      |
      | Either      |
      | Gifted sub  |
      | Prime       |
    When I press "Add a step"
    Then the steps to choose from have these among others:
      | group  | choice               | mark |
      | Twitch | Set the stream title | New  |
      | Twitch | Set the category     | New  |
      | Twitch | Make a clip          | New  |
      | Twitch | Add a stream marker  | New  |

  @core @9f/live-title-change-rule
  Scenario: A rule on my category runs once for each change of it, wherever I make it, and for nothing else
    Given my category is "Just Chatting"
    And I have the rule "Now on", with:
      | what   | is                                       |
      | When   | The title or category changes: Category |
      | Does   | Say "Now on {category}" in chat          |
    When I change "Category" to "Minecraft" on Twitch's own site
    Then ShowSteward says "Now on Minecraft" in chat
    When I save the stream info, with:
      | what     | is  |
      | Category | Art |
    Then ShowSteward says "Now on Art" in chat
    When I change "Title" to "Nether tonight!" on Twitch's own site
    And I change "Language" to "German" on Twitch's own site
    Then nothing is said in chat

  @core @show/rule-never-starts-itself
  Scenario: A rule that changes the category doesn't start itself again
    Given I have the rule "Back to Minecraft", with:
      | what   | is                                       |
      | When   | The title or category changes: Category |
      | Does   | Set the category to Minecraft            |
    When I change "Category" to "Art" on Twitch's own site
    Then my category is "Minecraft"
    When 10 seconds pass
    Then the rule "Back to Minecraft" runs 1 time

  @core @9f/another-channel-shouts-you
  Scenario: Another channel shouting me out starts a rule
    Given I have the rule "Thanks", with:
      | what | is                             |
      | When | Another channel shouts you out |
      | Does | Say "Thanks {user}!" in chat   |
    When OtherStreamer shouts me out
    Then ShowSteward says "Thanks OtherStreamer!" in chat

  @core @show/clip-rule-tested-without-twitch
  Scenario: Testing a rule that makes a clip makes none
    Given I have the rule "Clip it", with:
      | what | is                         |
      | When | Someone raids me           |
      | Does | Make a clip                |
      | Then | Say "{clip_url}" in chat   |
    When I test the rule "Clip it"
    Then I am told "Test run: would make a clip on Twitch."
    And the test lists the chat message, with a made-up clip link
    And nothing is sent to Twitch
    And nothing is said in chat
