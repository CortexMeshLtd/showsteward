Feature: Connecting my Discord channel

  @screen @61/wrong-address-refused
  Scenario: Pasting the webhook's address, wrong and then right
    Given Discord isn't connected
    When I open the Integrations page
    And I press "Connect" on "Discord"
    And I press "Connect and send a test"
    Then the page says:
      | words                                                              |
      | In Discord, open the channel's settings (the cog beside its name). |
      | Press Integrations, then Webhooks, then New Webhook.               |
      | Press Copy Webhook URL, and paste it here.                         |
      | Paste the webhook's address first.                                 |
    When I type "https://youtube.com/watch?v=abc" in "Webhook address"
    And I press "Connect and send a test"
    Then the page says "That isn't a Discord webhook address. In Discord, press Copy Webhook URL and paste it here: it starts https://discord.com/api/webhooks/."
    And "Webhook address" has the words "https://youtube.com/watch?v=abc"
    When I type my webhook's address in "Webhook address"
    And I press "Connect and send a test"
    Then the page says "The channel of the webhook “Stream alerts”, with the address ending …"
    And the page shows only the last 4 letters of my webhook's address

  @screen @61/connected-card @61/switches-and-words
  Scenario: Nothing is posted until I switch it on, and Discord's card says so
    Given I have just connected Discord
    When I open the Integrations page
    Then these say:
      | what    | says              |
      | Discord | Nothing is posted |
      | Discord | Stream alerts     |
      | Discord | 0 of 4 posts on   |
    When I press "Manage" on "Discord"
    Then my settings are:
      | setting                   | is  |
      | You went live             | off |
      | The recap                 | off |
      | A change to your schedule | off |
      | A new clip                | off |
    When I open the Home page
    And I open "What's set up"
    Then "Discord" says "Nothing is posted"
    When I open the Discord page
    And I turn on "You went live"
    And I turn on "A new clip"
    And I open the Integrations page
    Then "Discord" says "Connected"
    And "Discord" says "2 of 4 posts on"
    When I open the Home page
    And I open "What's set up"
    Then "Discord" says "Connected"

  @core @show/bad-address-connects-nothing
  Scenario Outline: When the address can't be used, nothing is connected
    Given Discord isn't connected
    When I connect Discord with the address of "<what>"
    Then I am told "<words>"
    And Discord isn't connected
    And nothing is sent to Discord

    Examples:
      | what                          | words                                                                                                                                  |
      | a YouTube video               | That isn't a Discord webhook address. In Discord, press Copy Webhook URL and paste it here: it starts https://discord.com/api/webhooks/. |
      | a webhook that was deleted    | Discord doesn't know this address. It may have been deleted: copy it again from the channel's Integrations, Webhooks.                  |
      | a webhook, while I am offline | Discord didn't answer. Check this PC is online, then try again.                                                                        |

  @core @61/connect-and-test-post @61/deleted-webhook-replaced
  Scenario: Tests ping nobody, a deleted webhook is replaced, and disconnecting ends it all
    Given Discord isn't connected
    When I connect Discord with the address of "my webhook"
    Then Discord is sent:
      | what  | is                                                               |
      | Words | ShowSteward is connected. Its posts will appear in this channel. |
      | Pings | nobody                                                           |
    When I turn on "You went live"
    And I set "What to post" to "Live now: {title}"
    And I set "Who gets pinged" to "Everyone (@everyone)"
    And I press "Send a test"
    Then Discord is sent:
      | what  | is     |
      | Pings | nobody |
    When my webhook is deleted in Discord
    And I press "Send a test"
    Then I am told "Discord says this address is gone: someone deleted it in Discord. Paste a new one."
    When I connect Discord with the address of "another webhook"
    Then Discord is sent:
      | what  | is                                                               |
      | Words | ShowSteward is connected. Its posts will appear in this channel. |
    And my settings are:
      | setting       | is                |
      | You went live | on                |
      | What to post  | Live now: {title} |
    When I disconnect Discord
    And my stream starts
    And 2 minutes pass
    Then nothing is sent to Discord

  @core @61/address-not-in-files
  Scenario: The address never leaves this computer in a file
    Given Discord isn't connected
    When I connect Discord with the address of "my webhook"
    Then Discord is connected
    And "my webhook's address" is in my computer's secure store
    When I save a "set-up file"
    And I save a "support bundle"
    Then "my webhook's address" is in none of ShowSteward's files
    And "my webhook's secret" is in none of ShowSteward's files

  @core @show/bad-new-address-keeps-the-old
  Scenario: A mistake in a new address keeps the one that works
    Given Discord is connected
    And "A new clip" is on
    And I am live
    When I connect Discord with the address of "a webhook that was deleted"
    Then I am told "Discord doesn't know this address. It may have been deleted: copy it again from the channel's Integrations, Webhooks."
    When a clip is made by "my deck button"
    Then Discord has 1 post from me

  @screen @61/disconnect-asks-first
  Scenario: Both pages say that the address is gone, and Disconnect asks first
    Given my webhook was deleted in Discord
    When I open the Integrations page
    Then "Discord" says "Needs you"
    When I press "Manage" on "Discord"
    Then the page says "Discord says this address is gone"
    And I can press "Paste a new one"
    When I press "Disconnect"
    Then I am asked "Disconnect Discord?"
    And the page says "ShowSteward stops posting to your channel and forgets the address. The webhook stays in Discord: delete it there if you don't want it any more."
    When I answer "Disconnect"
    And I open the Integrations page
    Then "Discord" is below "Available"

  @screen @61/ping-a-role
  Scenario: My own words, and who is pinged
    Given Discord is connected
    And my title is "Nether tonight!"
    When I open the Discord page
    And I press "Change the words" on "You went live"
    And I type "Live now: {title}" in "What to post"
    Then the preview shows "Live now: Nether tonight!"
    When I type "" in "What to post"
    And I press "Save"
    Then the page says "Type the words to post."
    When I press "Put back the starting words"
    Then "What to post" says "{channel} is live! Come and say hello."
    When I press "Save"
    And I choose "A role…" for "Who gets pinged"
    And I type "Fans" in "The role's id"
    And I press "Save"
    Then the page says "A role's id is a long number. In Discord, right-click the role and press Copy Role ID."
