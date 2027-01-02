Feature: A rule posts to Discord

  @screen @71/discord-step-choices
  Scenario: The step says where it posts and who gets pinged
    Given Discord isn't connected
    And I have the rule "Hello" open
    When I press "Add a step"
    Then I can't press "Post to Discord", as "Connect Discord first, in Integrations."
    And "Post to Discord" is under "Lights and other apps"
    When I connect Discord with the webhook "Stream news"
    And I add the step "Post to Discord"
    Then the page says "Stream news"
    And the page shows only the end of the webhook's address
    And "Who gets pinged" is set to "Nobody"
    And I can press:
      | button                    |
      | Change it in Integrations |
      | Insert {user}             |
      | Test                      |

  @core @commands/rule-posts-to-discord
  Scenario: Testing the rule posts nothing, somebody following does, and a deleted webhook says so
    Given Discord is connected
    And I have the rule "Hello", with:
      | what    | is                                 |
      | Trigger | Someone follows                    |
      | Step    | Post to Discord: "Welcome {user}!" |
    When I test the rule "Hello"
    Then the test says "Test run: listed, not posted"
    And nothing is sent to Discord
    When Kettle_Kat follows me
    Then Discord is sent:
      | what    | is                  |
      | Message | Welcome Kettle_Kat! |
      | Pings   | nobody              |
    When my webhook is deleted in Discord
    And Rookwood follows me
    Then the step "Post to Discord" of the rule "Hello" failed
    And the step "Post to Discord" of the rule "Hello" needs a look

  @core @71/discord-step-test
  Scenario: What a viewer wrote can't ping, link or change the look
    Given Discord is connected
    And I have the rule "Hello", with:
      | what            | is                                       |
      | Trigger         | Someone chats                            |
      | Step            | Post to Discord: "{user} says {message}" |
      | Who gets pinged | Nobody                                   |
    When I test the step "Post to Discord" of the rule "Hello", with:
      | what    | is                                |
      | Name    | *Dee*                             |
      | Message | @everyone see https://example.com |
    Then Discord is sent:
      | what    | is                                           |
      | Message | *Dee* says @everyone see https://example.com |
      | Pings   | nobody                                       |
    And Discord shows it as typed, with nothing bold and no link

  @core @commands/chosen-ping-is-real
  Scenario: Only the ping I chose is real
    Given Discord is connected
    And I have the rule "Hello", with:
      | what            | is                           |
      | Trigger         | Someone chats                |
      | Step            | Post to Discord: "{message}" |
      | Who gets pinged | Everyone online              |
    When Kettle_Kat says "@everyone" in chat
    Then Discord is sent:
      | what    | is              |
      | Message | @everyone       |
      | Pings   | Everyone online |

  @core @commands/discord-cannot-be-reached
  Scenario Outline: Discord doesn't take a post
    Given Discord is connected
    And I have the rule "Hello", with:
      | what    | is                                 |
      | Trigger | Someone follows                    |
      | Step    | Post to Discord: "Welcome {user}!" |
    And <what Discord does>
    When Kettle_Kat follows me
    Then the step "Post to Discord" of the rule "Hello" failed, as "<why>"

    Examples:
      | what Discord does               | why                                                                       |
      | Discord refuses, as "error 500" | Discord had trouble (error 500). Nothing was posted.                      |
      | Discord doesn't answer          | Discord didn't answer, so ShowSteward doesn't know whether it was posted. |

  @screen @71/command-step-needs-look
  Scenario Outline: A step that can't work any more says so
    Given I have the <thing> "<name>", with:
      | what | is                      |
      | Step | Post to Discord: "Tea!" |
    And I disconnected Discord
    When I open the <thing> "<name>"
    Then "Post to Discord" says "Needs a look: Connect Discord first, in Integrations."
    And "Post to Discord" is amber

    Examples:
      | thing   | name |
      | command | !tea |
      | rule    | Tea  |
