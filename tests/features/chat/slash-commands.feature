Feature: Twitch's slash commands in the chat box

  Background:
    Given I am signed in to Twitch

  @screen @6/slash-commands
  Scenario: The list of commands helps me type one
    When I type "/" in "Send a message"
    Then the list "Commands" has:
      | command   |
      | /timeout  |
      | /ban      |
      | /slow     |
      | /shoutout |
      | /announce |
    And I can press "/help See all 23 commands"
    When I type "/sl" in "Send a message"
    Then the list "Commands" has:
      | command  |
      | /slow    |
      | /slowoff |
    When I press the key "Escape"
    Then "Commands" closes
    And "Send a message" has the words "/sl"
    When I type "/help" in "Send a message"
    And I press the key "Enter"
    Then the list "Commands" has 23 rows
    And ShowSteward isn't asked to do anything
    When I type "/" in "Send a message"
    And I press the key "Down"
    And I press the key "Tab"
    Then "Send a message" has the words "/ban "
    And ShowSteward isn't asked to do anything

  @screen @chat/slash-commands-do-it
  Scenario Outline: "<typed>" does what it says, and is not sent as a message
    When I type "<typed>" in "Send a message"
    And I press the key "Enter"
    Then ShowSteward is asked to "<do>", with:
      | what  | is      |
      | Who   | <who>   |
      | For   | <for>   |
      | Words | <words> |
    And ShowSteward isn't asked to "Send a message"

    Examples:
      | typed                          | do                     | who        | for        | words     |
      | /slow 20                       | Turn on slow mode      |            | 20 seconds |           |
      | /slow                          | Turn on slow mode      |            | 30 seconds |           |
      | /followers 10m                 | Turn on followers only |            | 10 minutes |           |
      | /announce hello                | Announce               |            |            | hello     |
      | /shoutout Kettle_Kat           | Shout out              | Kettle_Kat |            |           |
      | /so @Kettle_Kat                | Shout out              | Kettle_Kat |            |           |
      | /vip Kettle_Kat                | Make VIP               | Kettle_Kat |            |           |
      | /unvip Kettle_Kat              | Remove VIP             | Kettle_Kat |            |           |
      | /timeout Kettle_Kat            | Time out               | Kettle_Kat | 10 minutes |           |
      | /timeout Kettle_Kat 1h adverts | Time out               | Kettle_Kat | 1 hour     | adverts   |
      | /timeout Kettle_Kat adverts    | Time out               | Kettle_Kat | 10 minutes | adverts   |
      | /untimeout Kettle_Kat          | End time-out           | Kettle_Kat |            |           |
      | /ban Kettle_Kat                | Ban                    | Kettle_Kat |            |           |
      | /unban Kettle_Kat              | Unban                  | Kettle_Kat |            |           |
      | /warn Kettle_Kat No adverts    | Warn                   | Kettle_Kat |            | No adverts |

  @screen @chat/slash-says-how
  Scenario Outline: A command typed wrongly says how to use it
    When I type "<typed>" in "Send a message"
    And I press the key "Enter"
    Then I am told "<told>"
    And "Send a message" has the words "<typed>"
    And ShowSteward isn't asked to do anything

    Examples:
      | typed                  | told                                                                       |
      | /ban                   | Say who to ban. Type /ban user [reason].                                   |
      | /warn Kettle_Kat       | Say who and why: the reason is shown to them. Type /warn user reason.      |
      | /announce              | Say what to announce. Type /announce message.                              |
      | /slow 2                | Slow mode waits from 3 to 120 seconds between messages.                    |
      | /slow 121              | Slow mode waits from 3 to 120 seconds between messages.                    |
      | /timeout Kettle_Kat 3w | A timeout lasts from 1 second to 2 weeks.                                  |
      | /dance                 | ShowSteward does not know /dance. Type /help to see the commands it knows. |

  @screen @chat/slash-kept-when-refused
  Scenario: A command Twitch refuses is kept so I can try again
    Given Twitch can't be reached
    When I type "/ban Kettle_Kat" in "Send a message"
    And I press the key "Enter"
    Then I am told "Twitch could not be reached, so nothing was changed. Try again."
    And "Send a message" has the words "/ban Kettle_Kat"

  @screen @chat/slash-that-asks-first
  Scenario Outline: "<typed>" asks first
    When I type "<typed>" in "Send a message"
    And I press the key "Enter"
    Then I am asked "<question>"
    And ShowSteward isn't asked to do anything

    Examples:
      | typed           | question                     |
      | /clear          | Clear chat for everyone?     |
      | /mod Kettle_Kat | Make Kettle_Kat a moderator? |
