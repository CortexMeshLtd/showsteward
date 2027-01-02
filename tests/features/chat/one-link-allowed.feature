Feature: Letting someone post a link

  Background:
    Given I am signed in to Twitch
    And "Links" is on

  @core @50/permit-names-who
  Scenario: A permit is for one link, from a moderator or from me, until I turn it off
    When ModMina says "!permit Kettle_Kat" in chat
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message stays in chat
    And my chat ends with:
      | who        | says        | marked                  |
      | Kettle_Kat | imgur.com/a | link allowed by ModMina |
    When Kettle_Kat says "imgur.com/b" in chat
    Then Kettle_Kat's message is deleted
    When I say "!permit Rookwood" in chat
    And Rookwood says "imgur.com/a" in chat
    Then Rookwood's message stays in chat
    And my chat ends with:
      | who      | says        | marked              |
      | Rookwood | imgur.com/a | link allowed by you |
    When I turn off "!permit name"
    And ModMina says "!permit Rookwood" in chat
    And Rookwood says "imgur.com/b" in chat
    Then Rookwood's message is deleted

  @core @chat/who-may-permit
  Scenario Outline: Only a moderator or I can use !permit
    When <who> says "!permit Rookwood" in chat
    And Rookwood says "imgur.com/a" in chat
    Then Rookwood's message is deleted

    Examples:
      | who        |
      | Kettle_Kat |
      | SubSam     |

  @core @chat/how-long-a-permit-lasts
  Scenario Outline: I choose how long somebody has to post their link
    Given "How long they have" is set to "<set to>"
    When ModMina says "!permit Kettle_Kat" in chat
    And <time> pass
    And Kettle_Kat says "hello" in chat
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message <does>

    Examples:
      | set to    | time       | does          |
      | 1 minute  | 50 seconds | stays in chat |
      | 1 minute  | 61 seconds | is deleted    |
      | 5 minutes | 4 minutes  | stays in chat |
      | 5 minutes | 6 minutes  | is deleted    |

  @core @chat/permit-ends-with-a-new-stream
  Scenario: A permit does not last into the next stream
    Given "How long they have" is set to "5 minutes"
    When ModMina says "!permit Kettle_Kat" in chat
    And 1 minute passes
    And my stream starts
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted

  @core @chat/permit-is-only-for-links
  Scenario: A permit is for a link, not for swearing
    Given "Swearing" is on
    And "How strict about swearing" is set to 'Everything, "damn" too'
    When ModMina says "!permit Kettle_Kat" in chat
    And Kettle_Kat says "oh damn imgur.com/a" in chat
    Then Kettle_Kat's message is deleted

  @core @chat/keep-the-built-in-permit
  Scenario: Keeping the built-in !permit beside a command of my own
    Given I have the command "!permit", with:
      | what          | is            |
      | Reply in chat | My own permit |
    When I press "Keep the built-in"
    And ModMina says "!permit Kettle_Kat" in chat
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message stays in chat
    And ShowSteward doesn't say "My own permit" in chat

  @core @50/let-allow-and-undo @chat/let-them-forgives
  Scenario: Letting them post it gives them another go, and always allowing opens the site for everyone
    Given my settings are:
      | setting                  | is          |
      | Sites anyone can link to | youtube.com |
    When Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    When I press "Let them post it" on Kettle_Kat's line
    Then I am told "Kettle_Kat can post one link in the next minute"
    When Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message stays in chat
    And my chat ends with:
      | who        | says        | marked              |
      | Kettle_Kat | imgur.com/a | link allowed by you |
    When Kettle_Kat says "imgur.com/b" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat isn't timed out
    When I press "Always allow imgur.com" on Kettle_Kat's line
    And these people chat:
      | who        | says        |
      | Kettle_Kat | imgur.com/c |
      | Rookwood   | imgur.com/d |
    Then I am told "imgur.com is allowed from now on"
    And my settings are:
      | setting                  | is                     |
      | Sites anyone can link to | youtube.com, imgur.com |
    And Kettle_Kat's message stays in chat
    And Rookwood's message stays in chat

  @core @chat/list-of-sites-full
  Scenario: The list of sites is full
    Given my settings are:
      | setting                  | is                 |
      | Sites anyone can link to | [100 other sites]  |
    When Kettle_Kat says "imgur.com/a" in chat
    And I press "Always allow imgur.com" on Kettle_Kat's line
    Then I am told "The list of sites is full. Take one off in Studio, Chat filters, Links."
    When Rookwood says "imgur.com/a" in chat
    Then Rookwood's message is deleted
