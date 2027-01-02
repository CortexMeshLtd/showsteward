Feature: Signing in to Twitch, and what ShowSteward may do there

  @core @2/everything-asked-once @shell/basics-then-everything
  Scenario: Twitch asks me everything once, or the basics first and the rest later
    Given I am not signed in to Twitch
    When I press "Connect Twitch"
    And I press "Authorise" on Twitch's website
    Then Twitch asked me 1 time to allow "everything ShowSteward can use"
    And nothing in ShowSteward asks for a permission
    When ShowSteward restarts
    Then I am signed in to Twitch
    And I am not asked anything
    When I disconnect Twitch
    And I press "Connect with the basics only"
    And I press "Authorise" on Twitch's website
    Then Twitch asked me 1 time to allow "chat, alerts and who is in chat"
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    When I press "Allow everything"
    And I press "Authorise" on Twitch's website
    Then Twitch asked me 1 time to allow "everything else ShowSteward can use"
    And nothing in ShowSteward asks for a permission

  @core @shell/sign-in-that-fails @shell/sign-in-while-offline @shell/cancel-a-sign-in
  Scenario: Every way signing in can come to nothing
    Given I am not signed in to Twitch
    When Twitch can't be reached
    And I press "Connect Twitch"
    Then I am told "ShowSteward could not reach Twitch. Check your internet connection and try again."
    When Twitch answers again
    And I press "Connect Twitch"
    And I press "Cancel" on Twitch's website
    Then I am told "The request was declined on Twitch, so nothing was connected."
    When I press "Connect Twitch"
    And 30 minutes pass
    Then I am told "The code ran out before it was approved. Start again to get a new one."
    When I press "Connect Twitch"
    Then I am shown a code to approve
    When I press "Cancel"
    And 1 minute passes
    Then nothing is sent to Twitch
    And I am not signed in to Twitch

  @core @shell/old-account-until-approved
  Scenario: The old account stays until the new one is approved
    Given I am signed in to Twitch as "MyChannel"
    When I press "Use a different account"
    And I press "Cancel" on Twitch's website
    Then I am signed in to Twitch as "MyChannel"
    When I press "Use a different account"
    And 30 minutes pass
    Then I am signed in to Twitch as "MyChannel"
    When I press "Use a different account"
    Then I am signed in to Twitch as "MyChannel"
    When I press "Authorise" on Twitch's website as "OtherStreamer"
    Then I am signed in to Twitch as "OtherStreamer"

  @core @shell/ask-for-one-permission @shell/only-my-account-adds-permissions
  Scenario: Allowing one more permission, first as somebody else by mistake
    Given I am signed in to Twitch as "MyChannel"
    And Twitch has not let ShowSteward "Ads"
    When I press "Ask now" on "Ads"
    And I press "Authorise" on Twitch's website as "OtherStreamer"
    Then I am told "That was approved as OtherStreamer, not MyChannel. To add permissions, approve as MyChannel, or sign out first to switch accounts."
    And I am signed in to Twitch as "MyChannel"
    And Twitch lets ShowSteward do everything but "Ads"
    When I press "Ask now" on "Ads"
    And Kettle_Kat says "still here?" in chat
    Then the Chat panel says "still here?"
    When I press "Authorise" on Twitch's website
    Then nothing in ShowSteward asks for a permission
    When Kettle_Kat says "and now?" in chat
    Then the Chat panel says "and now?"

  @core @shell/signed-out-stays-out
  Scenario: Signed out means signed out
    Given I am signed in to Twitch
    And Twitch is just renewing ShowSteward's sign-in
    When I disconnect Twitch
    And 10 seconds pass
    And ShowSteward restarts
    Then I am not signed in to Twitch

  @core @shell/bot-is-only-asked-for-chat @shell/bot-cannot-be-me
  Scenario: The bot account may only chat, and can't be my own account
    Given I am signed in to Twitch as "MyChannel"
    When I press "Connect bot account"
    Then Twitch asked me 1 time to allow "sending chat messages"
    When I press "Authorise" on Twitch's website as "MyChannel"
    Then I am told "MyChannel is your channel account. Sign in with the separate Twitch account you use as your bot."
    And my bot account isn't connected

  @screen @2c/connect-asks-everything @shell/the-code-to-approve
  Scenario: The code, and how much I allow
    Given it is "19:05"
    And I am not signed in to Twitch
    When I open the Twitch page
    And I press "Connect Twitch"
    Then "twitch.tv/activate" opens in my browser
    And I am told "Twitch opened in your browser. Approve the code ABCD-EFGH."
    And the page says:
      | words                    |
      | ABCD-EFGH                |
      | The code works until 19:35 |
    And I can press "Open twitch.tv/activate"
    When I press "Cancel"
    Then nothing in the corner says "ABCD-EFGH"
    And the page has no "Open twitch.tv/activate"
    When I press "Connect Twitch"
    And I press "Authorise" on Twitch's website
    Then the page says "All permissions granted"
    When I disconnect Twitch
    And I press "Connect with the basics only"
    And I press "Authorise" on Twitch's website
    Then the page says "2 permissions granted"

  @screen @2c/twitch-page-permissions @shell/what-each-permission-is-for @shell/missing-permissions-show
  Scenario: My account, and what ShowSteward may do on Twitch
    Given my channel is an Affiliate
    And I signed in to Twitch on "15 January 2025"
    And Twitch has not let ShowSteward "Ads"
    And Twitch has not let ShowSteward "Raids"
    When I open the Twitch page
    Then the page says, in this order:
      | what                           |
      | MyChannel                      |
      | Signed in                      |
      | Affiliate                      |
      | Signed in on 15 January 2025.  |
      | Use a different account        |
      | Sign out                       |
      | Bot account                    |
      | Permissions                    |
      | Allow everything               |
    And the list "Not asked yet" has:
      | permission | buttons |
      | Ads        | Ask now |
      | Raids      | Ask now |
    When I press "Allow everything"
    And I press "Authorise" on Twitch's website
    Then the page says "All permissions granted"
    When I open "Permissions"
    Then the list "Permissions" has:
      | permission                | says    |
      | Chat                      | Granted |
      | Alerts                    | Granted |
      | Moderation                | Granted |
      | AutoMod's held messages   | Granted |
      | Shield mode               | Granted |
      | Shout-outs                | Granted |
      | Polls and predictions     | Granted |
      | Channel rewards           | Granted |
      | Ads                       | Granted |
      | Raids                     | Granted |
      | Stream info               | Granted |
      | Clips                     | Granted |
      | Creator goals             | Granted |
      | VIPs and moderators       | Granted |
      | Blocked terms             | Granted |
      | Blocked words and AutoMod | Granted |
      | Twitch charity            | Granted |
      | Schedule                  | Granted |
      | Mod view                  | Granted |

  @screen @shell/what-twitch-lets-me-be
  Scenario Outline: A channel that is <kind>
    Given my channel on Twitch is "<kind>"
    When I open the Twitch page
    Then "MyChannel" says "<says>"

    Examples:
      | kind                              | says                |
      | a Partner                         | Signed in · Partner |
      | neither an Affiliate nor a Partner | Signed in           |

  @screen @2c/use-different-account @shell/sign-out-asks-first
  Scenario: Using a different account, and signing out
    Given I am signed in to Twitch as "MyChannel"
    When I open the Twitch page
    And I press "Use a different account"
    Then the page says "MyChannel stays signed in until the other account is approved."
    And I can press "Continue"
    When I press "Cancel"
    And I press "Sign out"
    Then I am asked "Sign out of Twitch?"
    When I answer "Stay signed in"
    Then I am signed in to Twitch
    When I press "Sign out"
    And I answer "Sign out"
    Then I am told "Signed out of Twitch"
    And I can press "Connect Twitch"

  @screen @2c/permission-dialog-from-feature @shell/permission-refused
  Scenario: A feature that needs one more permission, from the question to the answer
    Given my channel is an Affiliate
    And Twitch has not let ShowSteward "Ads"
    And I am live
    When I add the panel "Ads"
    And I press "Allow on Twitch" on "Ads"
    Then the page says:
      | words                                                       |
      | ShowSteward needs permission to manage ads                  |
      | Start an ad break when you press Run ad                     |
      | Snooze the next ad when Twitch allows it                    |
    When I press "Not now"
    Then the page doesn't say "ShowSteward needs permission to manage ads"
    When I press "Ask Twitch" on "Ads"
    And I press "Ask Twitch"
    And I press "Cancel" on Twitch's website
    Then the page says "Twitch did not give the permission"
    When I press "Ask Twitch again"
    And I press "Authorise" on Twitch's website
    Then the page says "Done. ShowSteward can manage ads"
    When I press "Carry on"
    Then the dashboard is open
    And the page doesn't say "Done. ShowSteward can manage ads"

  @screen @shell/leave-a-permission-off
  Scenario: Not now leaves the feature off, and says so
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "Turn shield mode on and off"
    When I open the dashboard
    And I press "Allow it on Twitch"
    And I press "Not now"
    Then the Chat panel says:
      | words                                               |
      | Shield mode can't be turned on from ShowSteward     |
      | Nothing else changes. Twitch still works as normal. |
    And I can press "Ask Twitch"

  @by-hand @to-build @2/connect-twitch-code @0/still-signed-in @shell/two-real-accounts
  Scenario: My real account, from the code to a second account
    Given I am on the Twitch page, not signed in, and have a second Twitch account
    When I press "Connect Twitch" and enter the code on Twitch
    Then Twitch lists everything once, and the title bar shows my channel's name
    And the Twitch checks in Diagnostics passed
    And nothing asks again when I use ads, polls or rewards
    When I quit ShowSteward from the tray icon, and start it from the Start menu
    Then I am still signed in
    When I press "Use a different account", go on, and approve it as the second one
    Then the page shows the second account

  @by-hand @to-build @2c/ask-now-for-permission @shell/real-ads-permission
  Scenario: Allowing one thing at a time with my real account
    Given I am live on my real channel, and connected it with the basics only
    When I press "Ask now" on one permission, and approve it in the browser that opens
    Then the row says "Granted"
    And a message typed on Twitch afterwards still shows in ShowSteward
    When I allow ads from the dashboard and approve it on Twitch
    Then it says "Done", and the time to the next ad shows after "Carry on"
