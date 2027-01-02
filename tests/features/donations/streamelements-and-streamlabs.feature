Feature: Tips on StreamElements, and donations on Streamlabs

  @core @79/real-tip-once @81/tip-plays-once
  Scenario Outline: A donation plays my Donation alert once
    Given <service> is connected
    When Kettle_Kat donates £5.00 on <service> with "for the new mic"
    Then Kettle_Kat's donation alert plays with "£5.00"
    And viewers see "for the new mic"
    And 1 alert plays
    And Activity says "Kettle_Kat donated £5.00 on <service>"
    And <service>'s recent events are:
      | who        | amount | message         |
      | Kettle_Kat | £5.00  | for the new mic |

    Examples:
      | service        |
      | StreamElements |
      | Streamlabs     |

  @core @79/tips-moderation
  Scenario: Tips I have to approve wait for my answer
    Given StreamElements is connected
    And I approve tips myself on StreamElements
    When Kettle_Kat donates £5.00 on StreamElements
    And Rookwood donates £3.00 on StreamElements
    Then 2 tips are waiting for me on StreamElements
    And no alert plays
    When I press "Allow" on Kettle_Kat's tip on StreamElements
    Then Kettle_Kat's donation alert plays with "£5.00"
    And 1 tip is waiting for me on StreamElements
    When all the alerts have played
    And I press "Reject" on Rookwood's tip on StreamElements
    Then no alert plays
    And 0 tips are waiting for me on StreamElements

  @core @donations/tip-without-a-name
  Scenario Outline: A tip without a name
    Given StreamElements is connected
    When StreamElements sends a donation of £5.00 from "<name>"
    Then somebody's donation alert plays with "£5.00"
    And viewers see "Someone"

    Examples:
      | name      |
      |           |
      | Anonymous |

  @core @79/moved-server @donations/refused-new-token-keeps-old @donations/new-token-puts-it-right
  Scenario: StreamElements moves to another server, refuses a token, and then wants a new one
    Given StreamElements is connected
    When StreamElements moves ShowSteward to another server
    And Kettle_Kat donates £5.00 on StreamElements
    Then 1 alert plays
    And StreamElements is connected
    When all the alerts have played
    And I connect StreamElements with "my JWT with one letter changed"
    Then I am told "StreamElements didn't accept that token. Copy the JWT from StreamElements again, with the right channel chosen, and paste it here."
    When Rookwood donates £3.00 on StreamElements
    Then Rookwood's donation alert plays with "£3.00"
    When all the alerts have played
    And StreamElements ends ShowSteward's sign-in
    And I connect StreamElements with "my new JWT"
    Then StreamElements is connected
    When SubSam donates £4.00 on StreamElements
    Then SubSam's donation alert plays with "£4.00"

  @core @79/wrong-token-refused
  Scenario Outline: A wrong token is refused
    When I connect StreamElements with "<token>"
    Then I am told "<words>"
    And StreamElements isn't connected
    And "<token>" isn't in my computer's secure store

    Examples:
      | token                          | words                                                                                                                                                       |
      | my Overlay Token               | That isn't a JWT. On StreamElements, open your channel's page from your picture at the top right and copy the token called JWT. The Overlay Token won't work. |
      | hello                          | That isn't a JWT. On StreamElements, open your channel's page from your picture at the top right and copy the token called JWT. The Overlay Token won't work. |
      | half of my JWT                 | That isn't a JWT. On StreamElements, open your channel's page from your picture at the top right and copy the token called JWT. The Overlay Token won't work. |
      | my JWT with one letter changed | StreamElements didn't accept that token. Copy the JWT from StreamElements again, with the right channel chosen, and paste it here.                           |

  @screen @79/page-and-steps @79/token-connects
  Scenario: The StreamElements page, from its steps to Connected
    Given StreamElements isn't connected
    When I open the StreamElements page
    Then the page says:
      | words                                                                                                                   |
      | Sign in to your dashboard on StreamElements' website.                                                                   |
      | Click your picture at the top right, then your channel's name, and choose the channel.                                  |
      | Copy the token called JWT. The Overlay Token won't work.                                                                |
      | If your StreamElements account has more than one platform linked, such as Twitch and YouTube, switch to your Twitch one |
      | What ShowSteward does with it                                                                                           |
      | It listens for tips, and nothing else.                                                                                 |
      | Stored locally: we have no access to it                                                                                |
      | Donors' email addresses thrown away                                                                                    |
    When I press "Open StreamElements"
    Then "streamelements.com" opens in my browser
    When I type "my Overlay Token" in "Your StreamElements JWT"
    Then "Your StreamElements JWT" shows dots in place of the words
    When I press "Connect"
    Then the page says "That isn't a JWT"
    And "Your StreamElements JWT" is empty
    When I type "my JWT" in "Your StreamElements JWT"
    Then the page doesn't say "That isn't a JWT"

  @screen @donations/streamelements-connected @donations/paste-a-new-token
  Scenario: Connected to StreamElements, and changing my token
    Given StreamElements isn't connected
    And I am on the StreamElements page
    When I type "my JWT" in "Your StreamElements JWT"
    And I press "Connect"
    Then the page says:
      | words                                      |
      | Connected                                  |
      | Listening for tips                         |
      | It is for the StreamElements channel 5e12a |
    When Kettle_Kat's tip waits for me on StreamElements
    Then the page says "1 tip is waiting for you on StreamElements"
    When I press "Paste a new JWT"
    Then the page says "Paste your new JWT"
    And "Your StreamElements JWT" is empty
    When I press "Keep the one I have"
    Then the page doesn't say "Paste your new JWT"
    And the page says "Connected"
    When StreamElements ends ShowSteward's sign-in
    And I press "Paste it again"
    Then the page says "Paste your new JWT"
    And "Your StreamElements JWT" is empty

  @screen @81/sign-in-waiting @81/signed-in-settings
  Scenario: The Streamlabs page, from signing in to Connected
    Given Streamlabs isn't connected
    When I open the Streamlabs page
    Then the page says "Streamlabs hasn't approved ShowSteward for everyone yet, so it may refuse your sign-in until it does."
    When I press "Sign in with Streamlabs"
    Then "streamlabs.com" opens in my browser
    And the page says "Waiting for Streamlabs"
    When I press "Stop waiting"
    Then the page says "Not connected"
    When I press "Sign in with Streamlabs"
    And I sign in to Streamlabs as "ComedyMonkey"
    Then the page says:
      | words                     |
      | Connected                 |
      | Signed in as ComedyMonkey |
      | Recent events             |
      | The follows, subs, bits and raids Streamlabs also passes on come from Twitch itself, so nothing plays twice. |
    And "Hide supporters' names" is off

  @core @81/hide-supporter-names
  Scenario: Hiding supporters' names keeps their message
    Given Streamlabs is connected
    And my Streamlabs settings are:
      | setting                | is |
      | Hide supporters' names | on |
    When Kettle_Kat donates £5.00 on Streamlabs with "for the new mic"
    Then somebody's donation alert plays with "£5.00"
    And viewers see "Someone"
    And viewers see "for the new mic"
    And Streamlabs's recent events are:
      | who     | amount |
      | Someone | £5.00  |
    When all the alerts have played
    And I change my Streamlabs settings to:
      | setting                | is  |
      | Hide supporters' names | off |
    And Kettle_Kat donates £5.00 on Streamlabs
    Then Kettle_Kat's donation alert plays with "£5.00"

  @core @donations/streamlabs-and-fourthwall
  Scenario Outline: A Fourthwall donation that Streamlabs sends too plays once
    Given Fourthwall is connected
    And Streamlabs is connected
    When Kettle_Kat donates £25.00 on Fourthwall
    Then Kettle_Kat's donation alert plays with "£25.00"
    When <time> pass
    And Streamlabs sends a donation of <amount> from "<name>"
    Then <alerts> plays

    Examples:
      | time       | amount   | name       | alerts   |
      | 30 seconds | £25.00   | Kettle_Kat | no alert |
      | 2 minutes  | £25.00   | KETTLE_KAT | no alert |
      | 3 minutes  | £25.00   | Kettle_Kat | 1 alert  |
      | 30 seconds | £25.01   | Kettle_Kat | 1 alert  |
      | 30 seconds | US$25.00 | Kettle_Kat | 1 alert  |
      | 30 seconds | £25.00   | Rookwood   | 1 alert  |

  @by-hand @donations/real-streamelements @donations/real-streamelements-token @donations/real-tips-moderation @to-build
  Scenario: The real StreamElements, from its token to approving tips
    Given I have a StreamElements account linked to my Twitch channel
    When I follow the 3 steps and paste the token I find
    Then the page says "Connected" and shows my channel's id
    When somebody tips me on my StreamElements page and somebody else follows me
    Then the Donation alert plays once and the Follow alert plays once
    When I turn on Tips Moderation there, get two tips, allow one and reject the other
    Then only the one I allowed plays its alert

  @by-hand @81/real-streamlabs @to-build
  Scenario: The real Streamlabs, closed and then open
    Given somebody tipped me £1 on Streamlabs while ShowSteward was closed
    And ShowSteward is open again
    When somebody tips me another £1 on Streamlabs
    Then only the second tip plays, once
