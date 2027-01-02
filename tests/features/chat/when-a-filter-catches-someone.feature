Feature: What happens when a chat filter catches someone

  Background:
    Given I am signed in to Twitch
    And "Links" is on
    And "Capitals" is on

  @core @chat/stricter-each-time
  Scenario: Each time is a little stricter, for that viewer only
    When Kettle_Kat says "THIS IS THE BEST STREAM" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat isn't timed out
    When Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat is timed out for 1 minute
    When 1 minute passes
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat is timed out for 10 minutes
    When Rookwood says "imgur.com/a" in chat
    Then Rookwood's message is deleted
    And Rookwood isn't timed out

  @core @chat/filters-never-ban
  Scenario: The filters never ban anybody
    Given Kettle_Kat has been caught 30 times this stream
    When Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat is timed out for 10 minutes
    And Kettle_Kat isn't banned

  @core @chat/fresh-start-next-stream
  Scenario: The next stream is a fresh start
    Given I am live
    And Kettle_Kat has been caught 2 times this stream
    When my stream ends
    And 1 day passes
    And my stream starts
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat isn't timed out
    And 1 message has been caught this stream

  @core @chat/my-own-steps
  Scenario: I choose what the first time brings, and what is said
    When I set "The first time" to "Delete it, and a 10 minute time-out"
    And I set "What ShowSteward says" to "{user}, no links please!"
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat is timed out for 10 minutes
    And ShowSteward says "@Kettle_Kat, no links please!" in chat

  @core @chat/who-is-left-alone
  Scenario: Who the filters leave alone
    When these people chat:
      | who        | says        |
      | Kettle_Kat | imgur.com/a |
      | VipVera    | imgur.com/a |
      | SubSam     | imgur.com/a |
      | ModMina    | imgur.com/a |
    Then Kettle_Kat's message is deleted
    And VipVera's message is deleted
    And SubSam's message is deleted
    And ModMina's message stays in chat
    And 3 messages have been caught this stream
    When I say "imgur.com/a" in chat
    Then my message stays in chat
    When I turn on "VIPs"
    And I turn on "Subscribers"
    And these people chat:
      | who      | says        |
      | VipVera  | imgur.com/b |
      | SubSam   | imgur.com/b |
      | Rookwood | imgur.com/b |
    Then VipVera's message stays in chat
    And SubSam's message stays in chat
    And Rookwood's message is deleted

  @core @chat/own-replies-never-caught
  Scenario: What ShowSteward says itself is never caught
    Given I connected my bot account "comedybot"
    And I have the command "!site", with:
      | what          | is           |
      | Reply in chat | imgur.com/me |
    And my settings are:
      | setting                  | is                                  |
      | Sites anyone can link to | youtube.com                         |
      | The first time           | Delete it, and a 10 minute time-out |
    When Kettle_Kat says "!site" in chat
    Then ShowSteward says "imgur.com/me" in chat
    And no message is deleted
    And my bot account isn't timed out

  @core @chat/caught-does-nothing-else @50/caught-stays-hidden-elsewhere
  Scenario: A caught message sets nothing off and is nowhere on stream
    Given on stream, "Chat" is showing
    And "Hide commands" is off
    And I have the command "!clip", with:
      | what          | is         |
      | Reply in chat | Clip made! |
    And I have the rule "Chatty", with:
      | what        | is                      |
      | Starts when | Someone chats           |
      | Step        | Play a sound: "#bonk"   |
      | Step        | Read the message aloud  |
    When Kettle_Kat says "!clip imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And ShowSteward doesn't say "Clip made!" in chat
    And the rule "Chatty" doesn't run
    And viewers hear nothing
    And viewers don't see "imgur.com/a"
    When Rookwood says "!clip" in chat
    Then ShowSteward says "Clip made!" in chat
    And viewers can hear "#bonk"
    And viewers can hear "!clip" read aloud
    And viewers see "!clip"

  @core @49/delete-permission-and-failure
  Scenario: Without permission a caught message is only kept off the stream, until I allow it
    Given Twitch has not let ShowSteward "Moderation"
    And on stream, "Chat" is showing
    When Kettle_Kat says "imgur.com/a" in chat
    And Rookwood says "imgur.com/a" in chat
    Then Kettle_Kat's message stays in chat
    And Rookwood's message stays in chat
    And viewers don't see "imgur.com/a"
    And Activity doesn't say "Kettle_Kat"
    And Activity doesn't say "Rookwood"
    When I let ShowSteward "Moderation" on Twitch
    And Kettle_Kat says "imgur.com/b" in chat
    Then Kettle_Kat's message is deleted

  @core @chat/how-often-it-says-why
  Scenario Outline: I choose how often it says why
    Given "Say why in chat" is set to "<how often>"
    When Kettle_Kat says "imgur.com/a" in chat
    And <time> seconds pass
    And Rookwood says "imgur.com/a" in chat
    Then Rookwood's message is deleted
    And ShowSteward answers <number> times

    Examples:
      | how often                | time | number |
      | At most every 30 seconds | 10   | 1      |
      | At most every 30 seconds | 30   | 2      |
      | Every time               | 10   | 2      |
      | Never                    | 10   | 0      |

  @core @chat/rude-name-not-repeated
  Scenario: It never repeats a name with a swear word in it
    Given "Say why in chat" is set to "Every time"
    And "How strict about swearing" is set to 'Everything, "damn" too'
    And Kettle_Kat is called "Damn_Dave" on Twitch
    When Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And nothing is said in chat

  @core @chat/longer-time-out-stands
  Scenario: A moderator's longer time-out is not cut short
    Given Kettle_Kat has been caught 1 time this stream
    When ModMina chooses "Timeout 1h" for Kettle_Kat on Twitch
    And 2 seconds pass
    And "imgur.com/a", which Kettle_Kat said just before that, reaches ShowSteward
    Then Twitch isn't sent "Time out"
    And Kettle_Kat is timed out for 1 hour

  @core @chat/undo-counts-for-what-came-before
  Scenario: Undo time-out lets them chat again, whatever they had sent before it
    Given Kettle_Kat has been caught 1 time this stream
    When Kettle_Kat says "THIS IS THE BEST STREAM" in chat
    Then Kettle_Kat is timed out for 1 minute
    When 4 caught messages are waiting to be deleted
    And "imgur.com/a", which Kettle_Kat said just before that, reaches ShowSteward
    And I press "Undo time-out" on Kettle_Kat's line
    And Twitch deletes the messages only after that
    Then I am told "Kettle_Kat can chat again"
    And Kettle_Kat's message is deleted
    And Kettle_Kat isn't timed out

  @core @chat/delete-tried-again
  Scenario: Trying again when Twitch did not delete it
    Given Twitch doesn't answer
    When Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message stays in chat
    When I press "Try again" on Kettle_Kat's line
    Then I am told "Twitch didn't answer."
    When Twitch answers again
    And I press "Try again" on Kettle_Kat's line
    Then Kettle_Kat's message is deleted
    And I am told "Message deleted"

  @core @chat/already-deleted-by-somebody
  Scenario: A message a moderator deleted first counts as deleted
    Given Twitch takes a while to answer
    When Kettle_Kat says "imgur.com/a" in chat
    And ModMina deletes it on Twitch before ShowSteward can
    Then 1 message has been caught this stream
    And my chat ends with:
      | who          | says                                                       | marked          |
      | Kettle_Kat   | imgur.com/a                                                | deleted: a link |
      | MyChannel    | @Kettle_Kat, links aren't allowed here. Ask a mod first. | ShowSteward     |
    And I am told nothing

  @core @50/one-activity-line-each @chat/activity-line-after-restart
  Scenario: Each message is in Activity once, and what it said is not kept
    Given ModMina is "Trusted" in my mod view
    And these people chatted:
      | who      | says  |
      | Rookwood | hello |
      | VipVera  | hello |
    When Kettle_Kat says "imgur.com/a" in chat
    Then Activity has:
      | line                           |
      | Deleted a link from Kettle_Kat |
    When ModMina presses "Delete" on Rookwood's message in my mod view
    And ModMina chooses "Delete message" for VipVera on Twitch
    And ModMina chooses "Timeout 10m" for Kettle_Kat on Twitch
    Then Activity has:
      | line                                               |
      | Kettle_Kat was timed out for 10 minutes by ModMina |
      | A message from VipVera was deleted                 |
      | ModMina deleted a message from Rookwood            |
      | Deleted a link from Kettle_Kat                     |
    And Activity says "message from" 2 times
    And Activity says "from Kettle_Kat" 1 time
    When ShowSteward restarts
    Then Activity has:
      | line                           | button |
      | Deleted a link from Kettle_Kat |        |
    And "imgur.com/a" is in none of ShowSteward's files

  @core @chat/what-was-said-is-forgotten
  Scenario: What was caught is kept for a day at most
    When Kettle_Kat says "imgur.com/a" in chat
    And 1 day passes
    Then Activity says "Deleted a link from Kettle_Kat"
    And ShowSteward no longer knows what Kettle_Kat said
