Feature: Messages the chat filters took out, in the Chat panel

  Background:
    Given I am signed in to Twitch

  @screen @50/line-in-message-place @chat/undo-goes-when-the-time-is-up
  Scenario: A quiet line stands where each message was, with what I can do about it
    Given these messages were caught:
      | who        | says                    | done                     |
      | Kettle_Kat | imgur.com/a             | deleted                  |
      | Rookwood   | THIS IS THE BEST STREAM | deleted                  |
      | SubSam     | imgur.com/c             | timed out for 1 minute   |
    When I open the dashboard
    Then my chat ends with:
      | who | says                                                          | marked |
      |     | Deleted a link from Kettle_Kat.                               | grey   |
      |     | Deleted a message in capitals from Rookwood.                  | grey   |
      |     | Deleted a link from SubSam and timed them out for 1 minute.   | grey   |
    And on each of these I can press:
      | on         | buttons                                          |
      | Kettle_Kat | Show it, Let them post it, Always allow imgur.com |
      | Rookwood   | Show it                                          |
      | SubSam     | Show it, Undo time-out                           |
    When 1 minute passes
    Then on each of these I can press:
      | on         | buttons                                          |
      | Kettle_Kat | Show it, Let them post it, Always allow imgur.com |
      | Rookwood   | Show it                                          |
      | SubSam     | Show it, Let them post it, Always allow imgur.com |

  @screen @50/show-and-hide-message
  Scenario: Showing a caught message to myself, all with the keyboard
    Given these messages were caught:
      | who        | says        | done    |
      | Kettle_Kat | imgur.com/a | deleted |
    And I have the dashboard open
    When I go to "Show it" with the keyboard
    And I press the key "Enter"
    Then my chat ends with:
      | who        | says        | marked                  |
      | Kettle_Kat | imgur.com/a | dimmed, deleted: a link |
    And the keyboard is on "Hide it"
    When I press the key "Enter"
    Then my chat ends with:
      | who | says                            | marked |
      |     | Deleted a link from Kettle_Kat. | grey   |
    And the keyboard is on "Show it"
    When I press the key "Tab"
    Then the keyboard is on "Let them post it"
    When I press the key "Tab"
    Then the keyboard is on "Always allow imgur.com"

  @screen @50/twitch-refuses
  Scenario: A message Twitch would not delete stays readable
    Given Twitch doesn't answer
    And these messages were caught:
      | who        | says        | done        |
      | Kettle_Kat | imgur.com/a | not deleted |
    When I open the dashboard
    Then the Chat panel says:
      | words                                              |
      | imgur.com/a                                        |
      | Links caught this, but Twitch did not delete it    |
      | Twitch didn't answer.                              |
    And "Links caught this, but Twitch did not delete it" is amber
    And I can press "Try again"

  @screen @50/permission-said-once
  Scenario: Missing permission is said once, not for each message
    Given Twitch has not let ShowSteward "Moderation"
    And these messages were caught:
      | who        | says        | done        |
      | Kettle_Kat | imgur.com/a | not deleted |
      | Rookwood   | imgur.com/b | not deleted |
    When I open the dashboard
    Then the page says "The filters can't delete anything until Twitch allows it." 1 time
    And I can press "Allow on Twitch"
    And my chat ends with:
      | who        | says        | marked              |
      | Kettle_Kat | imgur.com/a | not deleted: a link |
      | Rookwood   | imgur.com/b | not deleted: a link |

  @screen @50/buttons-in-activity @chat/caught-not-in-compact
  Scenario: Activity has the same line and buttons, and the compact strip has nothing of it
    Given these messages were caught:
      | who        | says        | done    |
      | Kettle_Kat | imgur.com/a | deleted |
    When I open the compact strip
    Then the compact strip doesn't say "imgur.com/a"
    When I open the dashboard
    And I choose "Mod"
    Then Activity has:
      | line                           |
      | Deleted a link from Kettle_Kat |
    And on each of these I can press:
      | on         | buttons                                           |
      | Kettle_Kat | Show it, Let them post it, Always allow imgur.com |
    When I press "Show it" on Kettle_Kat's line
    Then the Activity panel says "imgur.com/a"
    When I press "Let them post it" on Kettle_Kat's line
    Then the Chat panel says "You let them post it"
    And the page has no "Let them post it"

  @screen @chat/caught-words-not-kept
  Scenario: What somebody said is gone once ShowSteward has been closed
    Given these messages were caught:
      | who        | says        | done    |
      | Kettle_Kat | imgur.com/a | deleted |
    When ShowSteward restarts
    And I open the dashboard
    And I choose "Mod"
    Then Activity says "Deleted a link from Kettle_Kat"
    And the page has no "Show it"
    And the page doesn't say "imgur.com"

  @screen @50/small-window-and-keyboard
  Scenario: It all fits a small window with larger text
    Given "Text size" is set to "130%"
    And Kettle_Kat is called "a_viewer_with_a_very_long_name" on Twitch
    And these messages were caught:
      | who        | says                                                    | done    |
      | Kettle_Kat | https://a-site-with-a-very-very-long-name.example.com/a | deleted |
    When I open the dashboard
    And the dashboard is as small as it goes
    Then nothing in my chat is cut off
